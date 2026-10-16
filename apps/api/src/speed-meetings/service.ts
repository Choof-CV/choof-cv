import { randomBytes, randomUUID } from "node:crypto";
import { ProblemException } from "../common/errors/problem.exception.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import {
  DEMO_ACCOUNTS,
  type Account,
  type Decision,
  type Meeting,
  type MeetingInput,
  type MeetingState,
  type Registration,
} from "./model.js";
import type { MeetingRepository } from "./store.js";

export function fail(status: number, reason: string): never {
  const code =
    status === 403
      ? ErrorCode.FORBIDDEN
      : status === 404
        ? ErrorCode.NOT_FOUND
        : status === 401
          ? ErrorCode.UNAUTHORIZED
          : status === 429
            ? ErrorCode.TOO_MANY_REQUESTS
            : ErrorCode.CONFLICT;
  throw new ProblemException(status, code, { reason });
}
const normalized = (text: string) => text.trim().toLocaleLowerCase("fr");
export interface Signal {
  sequence: number;
  sender: string;
  kind: "offer" | "answer" | "ice" | "leave" | "renegotiate";
  payload: unknown;
}

/** Business rules shared by the demo API; the production identity/provider remain separate. */
export class SpeedMeetingService {
  private readonly sessions = new Map<string, { account: Account; expires: number }>();
  private readonly signals = new Map<string, Signal[]>();
  constructor(
    readonly store: MeetingRepository,
    private readonly now: () => number = Date.now,
    private readonly demo = true,
  ) {}

  login(id: string) {
    if (!this.demo) fail(403, "DEMO_DISABLED");
    const account = DEMO_ACCOUNTS.find((item) => item.id === id);
    if (!account) fail(401, "UNKNOWN_ACCOUNT");
    for (const [token, session] of this.sessions)
      if (session.expires <= this.now()) this.sessions.delete(token);
    if (this.sessions.size >= 100) fail(429, "SESSION_LIMIT");
    const token = randomBytes(32).toString("base64url");
    this.sessions.set(token, { account, expires: this.now() + 8 * 60 * 60_000 });
    return { token, account };
  }
  authenticate(header?: string): Account {
    if (!this.demo) fail(403, "DEMO_DISABLED");
    const session = this.sessions.get(header?.replace(/^Bearer /, "") ?? "");
    if (!session || session.expires <= this.now()) fail(401, "SESSION_EXPIRED");
    return session.account;
  }
  logout(header?: string) {
    this.sessions.delete(header?.replace(/^Bearer /, "") ?? "");
  }
  private timestamp() {
    return new Date(this.now()).toISOString();
  }
  private owner(actor: Account, meeting: Meeting, accounts: Account[]) {
    if (actor.role !== "recruiter" || meeting.ownerId !== actor.id) fail(403, "OWNER_REQUIRED");
    if (!this.demo && accounts.find((account) => account.id === actor.id)?.companyVerified !== true)
      fail(403, "COMPANY_VERIFICATION_REQUIRED");
  }
  private lookup(state: MeetingState, id: string): Meeting {
    const meeting = state.meetings.find((item) => item.id === id);
    if (!meeting) fail(404, "MEETING_NOT_FOUND");
    return meeting;
  }
  private eligible(account: Account, meeting: MeetingInput) {
    return (
      (!meeting.targetCity || normalized(account.city) === normalized(meeting.targetCity)) &&
      meeting.skills.every((skill) =>
        account.skills.some((candidateSkill) => normalized(skill) === normalized(candidateSkill)),
      )
    );
  }
  private notice(
    state: MeetingState,
    accountId: string,
    meetingId: string,
    kind: MeetingState["notices"][number]["kind"],
    key: string,
  ) {
    if (state.notices.some((notice) => notice.key === key && notice.accountId === accountId))
      return;
    state.notices.push({
      id: randomUUID(),
      accountId,
      meetingId,
      kind,
      createdAt: this.timestamp(),
      read: false,
      key,
    });
  }
  private audit(state: MeetingState, actor: Account, meetingId: string, action: string) {
    state.audit.push({ at: this.timestamp(), actor: actor.id, action, meetingId });
  }
  private registration(meeting: Meeting, candidateId: string): Registration {
    const registration = meeting.registrations.find(
      (item) => item.candidateId === candidateId && item.status !== "withdrawn",
    );
    if (!registration) fail(404, "REGISTRATION_NOT_FOUND");
    return registration;
  }
  private availableSlot(meeting: Meeting): number | null {
    const occupied = new Set(
      meeting.registrations.filter((item) => item.status !== "withdrawn").map((item) => item.slot),
    );
    for (let slot = 0; slot < meeting.capacity; slot++) {
      if (
        !occupied.has(slot) &&
        Date.parse(meeting.startsAt) + (slot + 1) * meeting.durationMinutes * 60_000 > this.now()
      )
        return slot;
    }
    return null;
  }
  private promote(state: MeetingState, meeting: Meeting) {
    const slot = this.availableSlot(meeting);
    const next = meeting.registrations.find((item) => item.status === "waitlisted");
    if (slot === null || !next) return;
    next.status = "confirmed";
    next.slot = slot;
    this.notice(state, next.candidateId, meeting.id, "promoted", `${next.id}:promoted`);
  }
  private view(meeting: Meeting, actor: Account, accounts: Account[]) {
    const owner = actor.id === meeting.ownerId;
    const mine = meeting.registrations.find(
      (item) => item.candidateId === actor.id && item.status !== "withdrawn",
    );
    return {
      ...meeting,
      invitedIds: owner ? meeting.invitedIds : meeting.invitedIds.filter((id) => id === actor.id),
      registrations: owner
        ? meeting.registrations.map((registration) => ({
            ...registration,
            candidateName: accounts.find((account) => account.id === registration.candidateId)
              ?.name,
          }))
        : mine
          ? [{ ...mine, note: "" }]
          : [],
      activeRegistrationId:
        owner || mine?.id === meeting.activeRegistrationId ? meeting.activeRegistrationId : null,
      activeStartedAt:
        owner || mine?.id === meeting.activeRegistrationId ? meeting.activeStartedAt : null,
      eligible: actor.role === "candidate" && this.eligible(actor, meeting),
      invited: meeting.invitedIds.includes(actor.id),
      counts: {
        confirmed: meeting.registrations.filter((item) => item.status === "confirmed").length,
        waitlisted: meeting.registrations.filter((item) => item.status === "waitlisted").length,
        present: meeting.registrations.filter((item) => item.checkedInAt !== null).length,
        completed: meeting.registrations.filter((item) => item.status === "completed").length,
        absent: meeting.registrations.filter((item) => item.status === "absent").length,
      },
    };
  }
  list(actor: Account) {
    return this.store.transaction((state) => {
      this.reminders(state);
      return state.meetings
        .filter(
          (meeting) =>
            meeting.ownerId === actor.id ||
            meeting.access === "public" ||
            meeting.invitedIds.includes(actor.id),
        )
        .map((meeting) => this.view(meeting, actor, state.accounts));
    });
  }
  notices(actor: Account) {
    return this.store.transaction((state) => {
      this.reminders(state);
      return state.notices.filter((item) => item.accountId === actor.id);
    });
  }
  tick() {
    return this.store.transaction((state) => {
      this.reminders(state);
    });
  }
  readNotice(actor: Account, id: string) {
    return this.store.transaction((state) => {
      const notice = state.notices.find((item) => item.id === id && item.accountId === actor.id);
      if (!notice) fail(404, "NOTICE_NOT_FOUND");
      notice.read = true;
      return notice;
    });
  }
  private reminders(state: MeetingState) {
    for (const meeting of state.meetings) {
      if (meeting.status === "closed" || meeting.status === "cancelled") continue;
      for (const item of meeting.registrations) {
        if (item.status !== "confirmed" || item.slot === null) continue;
        const openingAt = Date.parse(meeting.startsAt);
        if (openingAt > this.now() && openingAt - this.now() <= 15 * 60_000) {
          this.notice(
            state,
            item.candidateId,
            meeting.id,
            "opening_reminder",
            `${item.id}:opening`,
          );
        }
        const slotAt = Date.parse(meeting.startsAt) + item.slot * meeting.durationMinutes * 60_000;
        if (slotAt > this.now() && slotAt - this.now() <= 5 * 60_000) {
          this.notice(
            state,
            item.candidateId,
            meeting.id,
            "reminder",
            `${item.id}:reminder:${item.slot}`,
          );
        }
      }
    }
  }
  create(actor: Account, input: MeetingInput) {
    if (actor.role !== "recruiter") fail(403, "RECRUITER_REQUIRED");
    if (!this.demo && actor.companyVerified !== true) fail(403, "COMPANY_VERIFICATION_REQUIRED");
    if (Date.parse(input.startsAt) < this.now() - 60_000) fail(409, "START_IN_PAST");
    return this.store.transaction((state) => {
      if (this.demo && state.meetings.length >= 200) fail(429, "DEMO_MEETING_LIMIT");
      const current = state.accounts.find((account) => account.id === actor.id);
      if (!this.demo && current?.companyVerified !== true)
        fail(403, "COMPANY_VERIFICATION_REQUIRED");
      const meeting: Meeting = {
        ...input,
        company: !this.demo ? (current?.companyName ?? input.company) : input.company,
        id: randomUUID(),
        ownerId: actor.id,
        status: "published",
        createdAt: this.timestamp(),
        invitedIds: [],
        registrations: [],
        activeRegistrationId: null,
        activeStartedAt: null,
      };
      state.meetings.push(meeting);
      if (meeting.urgent && meeting.access === "public") {
        for (const account of state.accounts.filter(
          (item) => item.role === "candidate" && item.urgentConsent && this.eligible(item, meeting),
        )) {
          this.notice(state, account.id, meeting.id, "urgent", `${meeting.id}:urgent`);
        }
      }
      this.audit(state, actor, meeting.id, "created");
      return this.view(meeting, actor, state.accounts);
    });
  }
  invite(actor: Account, id: string, candidateIds: string[]) {
    return this.store.transaction((state) => {
      const meeting = this.lookup(state, id);
      this.owner(actor, meeting, state.accounts);
      if (
        meeting.status === "closed" ||
        meeting.status === "cancelled" ||
        Date.parse(meeting.endsAt) <= this.now()
      )
        fail(409, "MEETING_ENDED");
      const accounts = candidateIds.map((candidateId) =>
        state.accounts.find((item) => item.id === candidateId && item.role === "candidate"),
      );
      if (accounts.some((account) => !account || !this.eligible(account, meeting)))
        fail(409, "INELIGIBLE_INVITATION");
      for (const account of accounts)
        if (account && !meeting.invitedIds.includes(account.id)) {
          meeting.invitedIds.push(account.id);
          this.notice(state, account.id, id, "invitation", `${id}:invitation`);
        }
      this.audit(state, actor, id, "invited");
      return this.view(meeting, actor, state.accounts);
    });
  }
  register(actor: Account, id: string) {
    if (actor.role !== "candidate") fail(403, "CANDIDATE_REQUIRED");
    return this.store.transaction((state) => {
      const meeting = this.lookup(state, id);
      if (meeting.access === "invitation" && !meeting.invitedIds.includes(actor.id))
        fail(403, "INVITATION_REQUIRED");
      const current = this.demo ? actor : state.accounts.find((account) => account.id === actor.id);
      if (!current || !this.eligible(current, meeting)) fail(403, "CRITERIA_NOT_MET");
      if (
        meeting.status === "closed" ||
        meeting.status === "cancelled" ||
        Date.parse(meeting.endsAt) <= this.now()
      )
        fail(409, "MEETING_ENDED");
      if (
        meeting.registrations.some(
          (item) => item.candidateId === actor.id && item.status !== "withdrawn",
        )
      )
        fail(409, "ALREADY_REGISTERED");
      const slot = this.availableSlot(meeting);
      const registration: Registration = {
        id: randomUUID(),
        candidateId: actor.id,
        registeredAt: this.timestamp(),
        status: slot === null ? "waitlisted" : "confirmed",
        slot,
        checkedInAt: null,
        decision: null,
        note: "",
      };
      meeting.registrations.push(registration);
      this.notice(state, actor.id, id, "confirmed", `${registration.id}:confirmed`);
      this.audit(state, actor, id, "registered");
      return this.view(meeting, actor, state.accounts);
    });
  }
  withdraw(actor: Account, id: string) {
    return this.store.transaction((state) => {
      const meeting = this.lookup(state, id);
      const item = this.registration(meeting, actor.id);
      if (
        meeting.status === "closed" ||
        meeting.status === "cancelled" ||
        !["confirmed", "waitlisted"].includes(item.status) ||
        meeting.activeRegistrationId === item.id
      )
        fail(409, "CANNOT_WITHDRAW");
      item.status = "withdrawn";
      item.checkedInAt = null;
      this.promote(state, meeting);
      this.audit(state, actor, id, "withdrawn");
      return this.view(meeting, actor, state.accounts);
    });
  }
  checkIn(actor: Account, id: string) {
    return this.store.transaction((state) => {
      const meeting = this.lookup(state, id);
      const item = this.registration(meeting, actor.id);
      if (
        meeting.status !== "open" ||
        item.status !== "confirmed" ||
        Date.parse(meeting.endsAt) <= this.now()
      )
        fail(409, "WAITING_ROOM_UNAVAILABLE");
      item.checkedInAt ??= this.timestamp();
      this.audit(state, actor, id, "checked_in");
      return this.view(meeting, actor, state.accounts);
    });
  }
  status(actor: Account, id: string, status: "open" | "closed" | "cancelled") {
    return this.store.transaction((state) => {
      const meeting = this.lookup(state, id);
      this.owner(actor, meeting, state.accounts);
      if (meeting.status === "closed" || meeting.status === "cancelled") fail(409, "MEETING_ENDED");
      if (
        status === "open" &&
        (this.now() < Date.parse(meeting.startsAt) - 15 * 60_000 ||
          this.now() >= Date.parse(meeting.endsAt))
      )
        fail(409, "OUTSIDE_OPENING_WINDOW");
      if (status !== "open" && meeting.activeRegistrationId) fail(409, "FINISH_ACTIVE_INTERVIEW");
      meeting.status = status;
      if (status === "cancelled")
        for (const item of meeting.registrations.filter(
          (registration) =>
            registration.status === "confirmed" || registration.status === "waitlisted",
        ))
          this.notice(state, item.candidateId, id, "cancelled", `${id}:cancelled`);
      this.audit(state, actor, id, status);
      return this.view(meeting, actor, state.accounts);
    });
  }
  call(actor: Account, id: string, registrationId: string) {
    return this.store.transaction((state) => {
      const meeting = this.lookup(state, id);
      this.owner(actor, meeting, state.accounts);
      const item = meeting.registrations.find((registration) => registration.id === registrationId);
      if (!item) fail(404, "REGISTRATION_NOT_FOUND");
      if (
        meeting.status !== "open" ||
        meeting.activeRegistrationId ||
        !item.checkedInAt ||
        item.status !== "confirmed" ||
        this.now() < Date.parse(meeting.startsAt) ||
        this.now() >= Date.parse(meeting.endsAt)
      )
        fail(409, "CANNOT_START_INTERVIEW");
      meeting.activeRegistrationId = item.id;
      meeting.activeStartedAt = this.timestamp();
      this.signals.delete(item.id);
      this.notice(state, item.candidateId, id, "called", `${item.id}:called`);
      this.audit(state, actor, id, "interview_started");
      return this.view(meeting, actor, state.accounts);
    });
  }
  finish(actor: Account, id: string, registrationId: string, decision: Decision, note: string) {
    return this.store.transaction((state) => {
      const meeting = this.lookup(state, id);
      this.owner(actor, meeting, state.accounts);
      const item = meeting.registrations.find((registration) => registration.id === registrationId);
      if (!item || meeting.activeRegistrationId !== item.id) fail(409, "INTERVIEW_NOT_ACTIVE");
      item.status = "completed";
      item.decision = decision;
      item.note = note;
      meeting.activeRegistrationId = null;
      meeting.activeStartedAt = null;
      this.signals.delete(item.id);
      this.notice(state, item.candidateId, id, "decision", `${item.id}:decision`);
      this.audit(state, actor, id, "interview_completed");
      return this.view(meeting, actor, state.accounts);
    });
  }
  absent(actor: Account, id: string, registrationId: string) {
    return this.store.transaction((state) => {
      const meeting = this.lookup(state, id);
      this.owner(actor, meeting, state.accounts);
      const item = meeting.registrations.find((registration) => registration.id === registrationId);
      if (!item) fail(404, "REGISTRATION_NOT_FOUND");
      if (
        meeting.status !== "open" ||
        item.status !== "confirmed" ||
        item.checkedInAt ||
        meeting.activeRegistrationId === item.id ||
        item.slot === null ||
        this.now() < Date.parse(meeting.startsAt) + item.slot * meeting.durationMinutes * 60_000
      )
        fail(409, "CANNOT_MARK_ABSENT");
      item.status = "absent";
      this.audit(state, actor, id, "absent");
      return this.view(meeting, actor, state.accounts);
    });
  }
  private room(meeting: Meeting, actor: Account, registrationId: string) {
    const item = meeting.registrations.find((registration) => registration.id === registrationId);
    if (
      meeting.mode !== "remote" ||
      meeting.status !== "open" ||
      meeting.activeRegistrationId !== registrationId ||
      !item ||
      (actor.id !== meeting.ownerId && actor.id !== item.candidateId)
    )
      fail(403, "ROOM_ACCESS_DENIED");
    if (
      !meeting.activeStartedAt ||
      this.now() >= Date.parse(meeting.activeStartedAt) + meeting.durationMinutes * 60_000
    ) {
      fail(403, "INTERVIEW_TIME_EXPIRED");
    }
    return item;
  }
  sendSignal(
    actor: Account,
    id: string,
    registrationId: string,
    kind: Signal["kind"],
    payload: unknown,
  ) {
    return this.store.transaction((state) => {
      const meeting = this.lookup(state, id);
      this.room(meeting, actor, registrationId);
      if (
        (kind === "offer" && actor.id !== meeting.ownerId) ||
        ((kind === "answer" || kind === "renegotiate") && actor.id === meeting.ownerId)
      )
        fail(403, "INVALID_SIGNAL_ROLE");
      const messages = this.signals.get(registrationId) ?? [];
      if (messages.length >= 500) fail(429, "SIGNAL_LIMIT");
      const signal: Signal = { sequence: messages.length + 1, sender: actor.id, kind, payload };
      messages.push(signal);
      this.signals.set(registrationId, messages);
      return { sequence: signal.sequence };
    });
  }
  readSignals(actor: Account, id: string, registrationId: string, after: number) {
    return this.store.transaction((state) => {
      this.room(this.lookup(state, id), actor, registrationId);
      const messages = this.signals.get(registrationId) ?? [];
      return {
        cursor: messages.at(-1)?.sequence ?? 0,
        signals: messages.filter((item) => item.sequence > after && item.sender !== actor.id),
      };
    });
  }
}

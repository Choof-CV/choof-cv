import { useTranslation } from "react-i18next";
import { AppText, Badge, Button } from "../../components/index.ts";
import type { Campaign } from "../../services/campaigns/campaigns.ts";
import { CampaignMediaView } from "./CampaignMedia.tsx";

export function CampaignPreview({
  campaign,
  mediaUri,
  token,
}: {
  campaign: Pick<Campaign, "title" | "body" | "sponsored" | "endsAt" | "action" | "media"> & {
    company: { name: string };
  };
  mediaUri: string | null;
  token?: string;
}) {
  const { t } = useTranslation();
  return (
    <>
      <AppText variant="label">{campaign.company.name}</AppText>
      <Badge label={t(campaign.sponsored ? "campaigns.sponsored" : "campaigns.professional")} />
      <AppText variant="h2">{campaign.title}</AppText>
      {campaign.media ? (
        <CampaignMediaView media={campaign.media} uri={mediaUri} token={token} visible />
      ) : null}
      <AppText>{campaign.body}</AppText>
      {Number.isFinite(Date.parse(campaign.endsAt)) ? (
        <AppText variant="caption">
          {t("campaigns.until", { date: new Date(campaign.endsAt).toLocaleString() })}
        </AppText>
      ) : null}
      <Button disabled label={t(`campaigns.actions.${campaign.action.kind}`)} onPress={() => {}} />
    </>
  );
}

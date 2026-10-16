import { createContext, useContext } from "react";
import type { AdminApi } from "./api.ts";
import type { StaffSession } from "./contracts.ts";

export const AdminContext = createContext<{ api: AdminApi; session: StaffSession } | null>(null);
export function useAdmin() {
  const value = useContext(AdminContext);
  if (!value) throw new Error("Staff session required");
  return value;
}

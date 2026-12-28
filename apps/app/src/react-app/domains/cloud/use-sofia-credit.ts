import { useQuery } from "@tanstack/react-query";

import { createDenClient, ensureDenActiveOrganization, getDenBillingUrl, isDenOrgAdminRole, readDenSettings } from "@/app/lib/den";
import { useDenAuth } from "./den-auth-provider";

/** The signed-in organization's Sofia credit, and whether this person can add more. */
export function useSofiaCredit(enabled: boolean) {
  const { isSignedIn, user } = useDenAuth();
  const settings = readDenSettings();
  const { data } = useQuery({
    queryKey: ["sofia-credit", settings.baseUrl, settings.activeOrgId, user?.id],
    enabled: enabled && isSignedIn,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
    queryFn: async () => {
      const current = readDenSettings();
      const client = createDenClient({ baseUrl: current.baseUrl, token: current.authToken ?? "" });
      const [billing, organization] = await Promise.all([
        client.getBillingStatus({ includePortal: false, includeInvoices: false }),
        ensureDenActiveOrganization().catch(() => null),
      ]);
      return {
        availableUsd: billing.availableUsd,
        canManage: organization ? isDenOrgAdminRole(organization.role) : null,
      };
    },
  });
  return {
    availableUsd: data?.availableUsd ?? null,
    canManage: data?.canManage ?? null,
    billingUrl: getDenBillingUrl(settings.baseUrl),
  };
}

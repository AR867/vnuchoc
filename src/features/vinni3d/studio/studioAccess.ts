/**
 * Who may open the Vinni 3D Studio. Kept in its own tiny module so the application shell can decide whether to show the
 * link without loading the Studio itself (which is a lazily loaded chunk).
 */
export const canOpenVinniStudio = (user: { isAdmin?: boolean } | null | undefined): boolean => {
  let dev = false;
  try {
    dev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
  } catch {
    dev = false;
  }
  return Boolean(user?.isAdmin) || dev;
};

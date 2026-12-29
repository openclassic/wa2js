export interface NetworkFacts {
  visible: boolean;
  online: boolean;
  saveData: boolean;
  cellular: boolean;
  effectiveType?: string;
}
const eligible = (n: NetworkFacts) => n.visible && n.online && !n.saveData;
export const permits = (n: NetworkFacts, movie = false) =>
  eligible(n) && !(movie && n.cellular) && !["slow-2g", "2g", "3g"].includes(n.effectiveType ?? "");
// Only confirmed handoffs may use this slower path.
export const constrainedPreload = (n: NetworkFacts) => eligible(n) && n.effectiveType === "3g";

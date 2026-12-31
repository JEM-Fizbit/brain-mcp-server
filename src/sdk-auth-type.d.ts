// Type-only compatibility for the separately maintained authentication module.
// No v1 package or runtime alias is needed.
declare module "@modelcontextprotocol/sdk/server/auth/types.js" {
  export type AuthInfo = import("@modelcontextprotocol/server").AuthInfo;
}

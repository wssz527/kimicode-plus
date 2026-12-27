import { coreRequest } from "./api";

export interface VaultStatus {
  unlocked: boolean;
  refs: string[];
  backend: string;
  osKeychain?: boolean;
  osKeychainAvailable?: boolean;
  osKeychainRetryable?: boolean;
  osKeychainBackend?: string;
  legacyPasswordVault?: boolean;
}

export const features = {
  vault: () => coreRequest<VaultStatus>("/credentials"),
  retryVault: () => coreRequest<VaultStatus>("/credentials/retry", { method: "POST", body: {} }),
  resetVault: () => coreRequest<VaultStatus>("/credentials/reset", { method: "POST", body: { confirm: true } }),
  unlock: (password: string) => coreRequest("/credentials/unlock", { method: "POST", body: { password } }),
  saveSecret: (ref: string, value: string) => coreRequest("/credentials", { method: "PUT", body: { ref, value } }),
  deleteSecret: (ref: string) => coreRequest(`/credentials/${ref.split("/").map(encodeURIComponent).join("/")}`, { method: "DELETE" }),
};

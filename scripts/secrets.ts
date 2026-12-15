export const secretPatterns: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  {
    id: "private-key",
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/,
  },
  { id: "aws-key", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  {
    id: "github-token",
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/,
  },
  { id: "github-pat", pattern: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/ },
  {
    id: "api-key",
    pattern: /\bsk-(?:ant-api\d+-|proj-)[A-Za-z0-9_-]{20,}\b/,
  },
  { id: "stripe-key", pattern: /\b(?:sk|rk)_live_[A-Za-z0-9]{24,}\b/ },
  { id: "slack-token", pattern: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
  { id: "google-api-key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
];

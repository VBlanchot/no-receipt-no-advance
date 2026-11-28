const config = {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "scope-enum": [
      2,
      "always",
      [
        "domain",
        "governance",
        "workflow",
        "covenant",
        "receipt",
        "ai",
        "ledger",
        "ui",
        "api",
        "e2e",
        "ci",
        "docs",
        "deps",
      ],
    ],
    "subject-max-length": [2, "always", 72],
    "body-max-line-length": [1, "always", 100],
  },
};

export default config;

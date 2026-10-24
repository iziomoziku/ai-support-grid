import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { errorCode, requireEnv } from "./config.ts";

describe("requireEnv", () => {
  it("returns the value when the variable is set", (t) => {
    t.after(() => delete process.env.TEST_REQUIRED_VAR);
    process.env.TEST_REQUIRED_VAR = "value";

    assert.equal(requireEnv("TEST_REQUIRED_VAR"), "value");
  });

  it("throws a clear error when the variable is missing", () => {
    assert.throws(() => requireEnv("TEST_MISSING_VAR"), {
      message: "missing environment variable TEST_MISSING_VAR",
    });
  });
});

describe("errorCode", () => {
  it("returns only the code, never the error details", () => {
    const error = Object.assign(new Error("duplicate key"), {
      code: "23505",
      detail: "Key (email)=(customer@example.com) already exists.",
    });

    assert.equal(errorCode(error), "23505");
  });

  it("returns UNKNOWN when there is no string code", () => {
    assert.equal(errorCode(new Error("boom")), "UNKNOWN");
    assert.equal(errorCode(null), "UNKNOWN");
    assert.equal(errorCode({ code: 42 }), "UNKNOWN");
  });
});

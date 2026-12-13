import assert from "node:assert/strict";
import { test } from "node:test";
import { currentSourceUrl } from "@/lib/error-codes/source-links";

test("Bosch appliance pages lose the trailing slash that breaks them; other links are untouched", () => {
  const index = "https://www.bosch-home.com/us/owner-support/error-codes/";
  for (const appliance of ["washers", "dishwashers", "refrigeration", "slide-in-ranges"]) {
    assert.equal(currentSourceUrl(`${index}${appliance}/`), `${index}${appliance}`);
    assert.equal(currentSourceUrl(`${index}${appliance}`), `${index}${appliance}`);
  }
  assert.equal(currentSourceUrl("http://bosch-home.com/us/owner-support/error-codes/Washers/"), `${index}washers`);
  assert.equal(currentSourceUrl(`${index}washers/?lang=en`), `${index}washers?lang=en`);
  assert.equal(currentSourceUrl(index), index);
  assert.equal(currentSourceUrl(`${index}washers-dryers/`), `${index}washers-dryers/`);
  assert.equal(currentSourceUrl("https://example.com/a/"), "https://example.com/a/");
  assert.equal(currentSourceUrl(null), null);
});

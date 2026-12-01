const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = readFileSync(path.join(__dirname, "../content.js"), "utf8");
const profile = {
  name: "Example Person",
  email: "person@example.com",
  phone: "09120000000",
  address: "123 Example Street",
};

async function autofill(attributes) {
  const events = [];
  const field = {
    tagName: "INPUT",
    type: "text",
    value: "",
    ...attributes,
    getAttribute(name) {
      return attributes[name] || null;
    },
    closest() {
      return null;
    },
    dispatchEvent(event) {
      events.push(event.type);
    },
  };
  let onMessage;
  vm.runInNewContext(source, {
    window: { addEventListener() {} },
    document: {
      addEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return [field]; },
    },
    CSS: { escape: (value) => value },
    Event: class {
      constructor(type) { this.type = type; }
    },
    chrome: {
      storage: { sync: { get: (_, callback) => callback({ profile }) } },
      runtime: { onMessage: { addListener: (listener) => { onMessage = listener; } } },
    },
  });
  const response = await new Promise((resolve) => {
    assert.equal(onMessage({ type: "AUTOFILL_NOW" }, {}, resolve), true);
  });
  return { value: field.value, events, ...response };
}

for (const name of ["username", "user_name", "user-name", "userName"]) {
  test(`does not fill ambiguous ${name} with a person's name`, async () => {
    const result = await autofill({ name });
    assert.equal(result.value, "");
    assert.equal(result.filledCount, 0);
    assert.equal(result.success, false);
    assert.deepEqual(result.events, []);
  });
}

for (const type of ["email", "tel"]) {
  test(`uses the ${type} input type for a username field`, async () => {
    const result = await autofill({ name: "username", type });
    assert.equal(result.value, type === "email" ? profile.email : profile.phone);
    assert.equal(result.filledCount, 1);
    assert.equal(result.success, true);
    assert.deepEqual(result.events, ["input", "change"]);
  });
}

for (const [attributes, key] of [
  [{ name: "username", placeholder: "Email or mobile number" }, "email"],
  [{ name: "username", "aria-label": "Mobile number" }, "phone"],
  [{ name: "name" }, "name"],
  [{ name: "fullName" }, "name"],
  [{ name: "first_name" }, "name"],
  [{ name: "lastName" }, "name"],
  [{ name: "emailAddress" }, "email"],
  [{ name: "phone_number" }, "phone"],
  [{ name: "shipping_address" }, "address"],
]) {
  test(`preserves ${JSON.stringify(attributes)} detection`, async () => {
    const result = await autofill(attributes);
    assert.equal(result.value, profile[key]);
    assert.equal(result.filledCount, 1);
    assert.deepEqual(result.events, ["input", "change"]);
  });
}

for (const attributes of [
  { name: "email", type: "password" },
  { name: "email", disabled: true },
  { name: "email", readOnly: true },
]) {
  test(`does not fill excluded fields ${JSON.stringify(attributes)}`, async () => {
    const result = await autofill(attributes);
    assert.equal(result.value, "");
    assert.equal(result.filledCount, 0);
    assert.deepEqual(result.events, []);
  });
}

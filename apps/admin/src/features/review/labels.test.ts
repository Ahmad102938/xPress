import { describe, expect, it } from "vitest";
import { PARTNER_DOC_TYPES, REQUESTABLE_CAPABILITIES, TYPE_DETAILS_KEYS } from "@acurexpress/core";
import en from "@/i18n/messages/en.json";

const labels = en.review as unknown as {
  docTypes: Record<string, string>;
  typeDetails: Record<string, string>;
  capabilities: Record<string, string>;
};

describe("review labels (A2 §9.5)", () => {
  it.each(Object.keys(PARTNER_DOC_TYPES))("document type %s has a label", (key) => {
    expect(labels.docTypes[key]?.trim()).toBeTruthy();
  });
  it.each(Object.values(TYPE_DETAILS_KEYS).flatMap((group) => [...group.allowed]))(
    "type detail %s has a label",
    (key) => {
      expect(labels.typeDetails[key]?.trim()).toBeTruthy();
    },
  );
  it.each([...REQUESTABLE_CAPABILITIES])("capability %s has a label", (key) => {
    expect(labels.capabilities[key]?.trim()).toBeTruthy();
  });
});

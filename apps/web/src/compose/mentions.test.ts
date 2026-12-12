import { expect, test } from "vitest";
import { blankDraft, type Draft } from "./draft";
import { mentionNotes, mentionsByPart } from "./mentions";

const draft = (over: {
  content?: string;
  description?: string;
  fieldValue?: string;
  title?: string;
  footer?: string;
}): Draft => {
  const base = blankDraft();
  const embed = {
    ...base.embeds[0]!,
    title: over.title ?? "",
    description: over.description ?? "",
    footer: { ...base.embeds[0]!.footer, text: over.footer ?? "" },
    fields: over.fieldValue
      ? [{ id: "f", name: "n", value: over.fieldValue, inline: false }]
      : [],
  };
  return { ...base, content: over.content ?? "", embeds: [embed] };
};

test("sorts mentions into the kinds they notify, by where they sit", () => {
  const found = mentionsByPart(
    draft({
      content: "hi <@100000000000000001> and **<@&200000000000000002>**, @here",
      description: "> <@&200000000000000002>",
      fieldValue: "@everyone",
    }),
  );
  expect([...found.text].sort()).toEqual(["everyone", "roles", "users"]);
  expect([...found.embeds].sort()).toEqual(["everyone", "roles"]);
});

test("titles, footers and mentions in code are not mentions", () => {
  const found = mentionsByPart(
    draft({
      content: "`@everyone` and ```<@100000000000000001>```",
      title: "@everyone",
      footer: "<@100000000000000001>",
    }),
  );
  expect(found.text.size).toBe(0);
  expect(found.embeds.size).toBe(0);
});

test("text mentions are quiet only while their option is off", () => {
  const message = draft({
    content: "<@100000000000000001> <@&200000000000000002> @everyone",
  });
  expect(mentionNotes(message, []).quiet).toEqual([
    "users",
    "roles",
    "everyone",
  ]);
  expect(mentionNotes(message, ["users", "everyone"]).quiet).toEqual(["roles"]);
  expect(mentionNotes(message, ["users", "roles", "everyone"]).quiet).toEqual(
    [],
  );
});

test("mentions only inside embeds are flagged, and not once the text has one", () => {
  expect(
    mentionNotes(draft({ description: "<@100000000000000001>" }), ["users"])
      .embedOnly,
  ).toBe(true);
  expect(
    mentionNotes(
      draft({
        description: "<@100000000000000001>",
        content: "<@100000000000000002>",
      }),
      [],
    ).embedOnly,
  ).toBe(false);
  expect(mentionNotes(draft({ description: "hello" }), []).embedOnly).toBe(
    false,
  );
});

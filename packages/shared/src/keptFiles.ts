/** Stands in for an upload ID when a file is one Discord already holds. */
const importedPrefix = "discord-";
export const importedFileId = (discordId: string) =>
  `${importedPrefix}${discordId}`;
export const isImportedFileId = (id: string) => id.startsWith(importedPrefix);

/** When Discord made an ID, as a Unix time in milliseconds. */
export const snowflakeTime = (id: string) =>
  Number(BigInt(id) >> 22n) + 1420070400000;

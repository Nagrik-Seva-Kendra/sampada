import { describe, expect, it } from "vitest";
import { bareSpot, maskChat } from "./wa-chats.js";

// Invented numbers only.
describe("words of a chat as they are kept", () => {
  it.each([
    ["mera aadhaar 2345 6789 0123 hai", "mera aadhaar XXXX XXXX 0123 hai"],
    ["आधार २३४५ ६७८९ ०१२३", "आधार XXXX XXXX 0123"],
    ["234567890123", "XXXX0123"],
    ["pan ABCDE1234F, abcde 1234 f", "pan XXXXXX234F, XXXXXX234F"],
    ["Your OTP is 482913. Do not share", "Your OTP is XXXX. Do not share"],
    ["ओटीपी: 482913", "ओटीपी: XXXX"],
    ["khata 30211234567 SBI", "khata XXXX4567 SBI"],
    ["card 4111 1111 1111 1234", "card XXXX1234"],
  ])("hidden: %s", (said, kept) => expect(maskChat(said)).toBe(kept));

  it.each([
    "9826012345 par call karo",
    "98260 12345",
    "+91 98260 12345",
    "+919826012345",
    "09826012345",
    "9826012345 9826012346",
    "31-12-2026 se 30-11-2027 tak",
    "15,00,000 ki registry, plot 1200 sqft, khasra 218/2, 45/1/2",
    "25 lakh, 474011",
    "GDA plot no 1234 5678",
  ])("stays: %s", (said) => expect(maskChat(said)).toBe(said));

  it("a pin without a name", () => {
    expect(["26.2183, 78.1828", "-1, 0.5"].every(bareSpot)).toBe(true);
    expect(["Phool Bagh, Gwalior", "26.2, 78.1 ke paas", ""].some(bareSpot)).toBe(false);
  });

  it("Hindi digits become ours, nothing else changes", () => {
    expect(maskChat("रकम १५ लाख")).toBe("रकम 15 लाख");
    expect(maskChat("")).toBe("");
  });
});

import { DEFAULT_OFFICE_FEES } from "@sampada/shared";
import { describe, expect, it } from "vitest";
import { type GuideState, guideReply } from "./guideline-chat.js";

const fees = DEFAULT_OFFICE_FEES;
const ask = (): GuideState => ({ mode: "guide", step: "NAME", amount: null, forCost: true });
const say = (...msgs: string[]) => msgs.reduce((t, m) => guideReply(t.state!, m, fees), { state: ask(), replies: [] as string[] } as ReturnType<typeof guideReply>);

describe("the place, written the way customers write it", () => {
  it.each([
    "Gwalior m ward 26 murar m 1000 sqft ka plot",
    "Gwalior Ward 26 Murar",
    "ward 26 murar",
    "murar ward 26",
    "मुरार वार्ड 26",
  ])("%s → मुरार (वार्ड 26)", (m) => {
    const t = say(m);
    expect(t.state?.step).toBe("PICK");
    expect(t.replies[0]).toContain("क्र. 349 — मुरार (वार्ड 26)");
  });

  it("only the ward: the colony asked, then found in that ward", () => {
    let t = say("Gwalior Ward 26");
    expect(t.state?.step).toBe("NAME");
    expect(t.replies[0]).toContain("वार्ड 26 में कई कॉलोनियाँ");
    t = guideReply(t.state!, "Murar", fees);
    expect(t.replies[0]).toContain("क्र. 349 — मुरार (वार्ड 26)");
  });

  it("ward not known: 'पता नहीं' lists the rows", () => {
    let t = say("thatipur");
    expect(t.state?.step).toBe("WARD");
    expect(t.replies[0]).toMatch(/इन वार्डों में है: .*24/);
    t = guideReply(t.state!, "पता नहीं", fees);
    expect(t.state?.step).toBe("PICK");
  });

  it("a wrong ward: the name's rows in its own wards", () => {
    const t = say("kampoo ward 44");
    expect(t.state?.step).toBe("WARD"); // kampoo is in many wards: which one, with the list
    expect(t.replies[0]).toContain("वार्ड 44 में \"kampoo\" नहीं मिला");
  });

  it("other districts: village with district, tehsil + village, district alone", () => {
    expect(say("morena urhana").replies[0]).toMatch(/1\. क्र\. 822 — उरहाना/);
    expect(say("Bhind gohad rampura").replies[0]).toContain("रामपुरा (1.5) (गोहड)");
    const d = say("shivpuri");
    expect(d.state?.district).toBe("shivpuri");
    expect(d.replies[0]).toContain("शिवपुरी ज़िले में संपत्ति किस कॉलोनी");
  });

  it("words that are not the name are left out (sqm, corner, near, gram, city center kept whole)", () => {
    expect(say("Gwalior adityapuram me plot 100 sqm").replies[0]).toContain("आदित्यपुरम");
    expect(say("सिरोल 30x50 का प्लॉट कॉर्नर").state?.name).toBe("सिरोल");
    expect(say("gole ka mandir ke paas 1200 sqft plot").state?.name).toBe("gole mandir");
    expect(say("gram jaderua").replies[0]).toContain("जड़ेरूआ");
    expect(say("new city center").replies[0]).toContain("न्यू सिटी सेन्टर");
    expect(say("Shivpuri link road").state?.district ?? null).toBeNull();
  });
});

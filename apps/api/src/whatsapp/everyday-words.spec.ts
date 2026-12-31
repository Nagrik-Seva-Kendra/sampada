import { Logger } from "@nestjs/common";
import { DEFAULT_ATTENDANCE_SETTINGS } from "@sampada/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withoutDoc } from "./cost-docs.js";
import { FrontDoorService } from "./front-door.service.js";
import { GUIDE_ASK_NAME, guideFacts, kinFacts, leaseFacts, localityOf } from "./guideline-chat.js";
import { COST_KIND_ASK } from "./wa-smart.js";

const PHONE = "919000005648";
beforeEach(() => {
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(Logger.prototype, level).mockImplementation((() => {}) as never);
});
function world() {
  let contact: any = null;
  const put = async ({ create, update, data }: any) => void (contact = contact ? { ...contact, ...(update ?? data) } : { gibberishStreak: 0, ...(create ?? data) });
  const prisma: any = {
    waContact: { findUnique: async () => contact, upsert: put, update: put, updateMany: put },
    draftIntake: { findMany: async () => [] },
    waOfficeFeeConfig: { findUnique: async () => null },
  };
  const attendance = { settings: async () => DEFAULT_ATTENDANCE_SETTINGS, holidays: async () => [] };
  const front = new FrontDoorService(prisma, { alertOwners: async () => 1 } as any, {} as any, {} as any, {} as any, { reply: async () => null } as any, attendance as any);
  const say = async (...said: string[]) => {
    let last = "";
    for (const t of said) last = (await front.handle(PHONE, t, async () => null)).replies.join("\n---\n");
    return last;
  };
  return { say, state: () => contact?.state ?? null };
}

describe("everyday words are not places", () => {
  it("only the place is left of an ordinary sentence", () => {
    for (const t of [
      "मुझे प्लॉट की रजिस्ट्री करवानी है कितना खर्च आएगा", "plot ki registry me kitna kharch ayega", "मेरे को मकान खरीदना है रजिस्ट्री का खर्चा बताइए",
      "bhai makan lena hai total kitna paisa lagega registry me", "apne bete ke naam plot karwana chahta hu", "sir mujhe registry ki jankari chahiye thi",
    ]) expect(guideFacts(t).name, t).toBeNull();
    expect(guideFacts("सुदामापुरी में 1500 फुट का प्लॉट है रजिस्ट्री में कितना खर्चा आएगा").name).toBe("सुदामापुरी");
    expect(guideFacts("agar murar me 1000 sqft plot lu to kitna padega").name).toBe("murar");
    expect(guideFacts("DD nagar me 2nd floor flat 1000 sqft").name).toBe("DD nagar");
  });

  it("but one right before a place word is the place's own name", () => {
    expect(localityOf("mujhe apna nagar me plot lena hai")).toBe("apna nagar");
    expect(localityOf("बैंक कॉलोनी में प्लॉट")).toBe("बैंक कॉलोनी");
    expect(localityOf("AB road par plot")).toBe("AB road");
    expect(localityOf("मेरी कॉलोनी में")).toBe("कॉलोनी");
  });

  it("'करवानी' is no longer looked up as a colony; only 'colony' said asks which", async () => {
    for (const t of ["मुझे प्लॉट की रजिस्ट्री करवानी है कितना खर्च लगेगा", "plot ki registry me kitna kharch ayega", "कॉलोनी में प्लॉट की रजिस्ट्री का खर्च", "makan ki registry kitne me hogi"])
      expect(await world().say(t), t).toBe(GUIDE_ASK_NAME);
  });

  it("a village whose name is an everyday word is found as the answer to 'which place?'", async () => {
    const w = world();
    await w.say("seoni me 1 hectare kheti registry kharcha");
    expect(w.state()).toMatchObject({ mode: "guide", step: "NAME", district: "seoni", name: null });
    expect(await w.say("Pati")).toContain("1. क्र. 1770 — पटी");
    expect(w.state()).toMatchObject({ mode: "guide", step: "PICK", district: "seoni", name: "pati" });
  });
});

describe("a place not found is asked again, nothing else", () => {
  it("another spelling goes on with the same property", async () => {
    const w = world();
    await w.say("मकान की रजिस्ट्री में कितना खर्च आएगा");
    expect(await w.say("abcxyzpur")).toContain("पंक्ति नहीं मिली");
    expect(await w.say("सुदामापुरी ग्वालियर")).toContain("सुदामापुरी (वार्ड 26)");
    expect(w.state()).toMatchObject({ mode: "guide", step: "PICK", type: "house", forCost: true });
  });

  it("'none of these' too, and the document stays a gift; another question is not taken for a place", async () => {
    const w = world();
    await w.say("बेटे को मकान दान करना है खर्च", "murar");
    expect(await w.say("0")).toContain("दूसरी तरह से");
    await w.say("sudamapuri");
    expect(w.state()).toMatchObject({ mode: "guide", step: "PICK", deed: "gift", kin: true, type: "house" });

    const other = world();
    await other.say("plot registry kharch", "abcxyzpur");
    expect(await other.say("office kab khulta hai")).toContain("समय:");
    expect(await other.say("Hy")).toContain("नमस्ते");
  });
});

describe("the ways a cost is asked", () => {
  it("'kitne me', a property with its place, DD nagar (no demand draft), a rate without a place", async () => {
    expect(await world().say("vasiyat kitne me banti hai")).toContain("📋 वसीयत का खर्च");
    expect(await world().say("हजीरा में मकान 800 फुट, खर्च")).not.toBe(COST_KIND_ASK);
    expect(await world().say("beta ke naam makan karna hai kitna kharcha lagega")).toBe(COST_KIND_ASK);
    expect(await world().say("flat ki registry ka kharcha DD nagar 1000 sqft")).toContain("दीनदयाल");
    const w = world();
    expect(await w.say("rate list")).toBe(GUIDE_ASK_NAME);
    await w.say("सुदामापुरी");
    expect(await w.say("1")).toContain("📋 सरकारी रेट");
  });

  it("a shop or home to be let out is a lease; its time and rent as said", async () => {
    const w = world();
    expect(await w.say("dukan kiraye par deni hai 5 saal ke liye 15000 mahina kitna kharcha lagega")).toBe(GUIDE_ASK_NAME);
    expect(w.state()).toMatchObject({ deed: "lease", type: "shop", lease: { months: 60, rent: 15_000 } });
    expect(await world().say("makan kiraye pe dena hai 11 mahine ke liye agreement ka kharcha")).toContain("*कुल सरकारी खर्च: ₹1,500*");
    expect(leaseFacts("lease deed 5 years 20000 per month")).toMatchObject({ months: 60, rent: 20_000 });
    expect(leaseFacts("9 साल के लिए किराया 12,000 हर 2 साल 5% बढ़ेगा")).toEqual({ months: 108, rent: 12_000, risePct: 5, riseEvery: 2 });
    expect(leaseFacts("3 साल 6 महीने, 12 हज़ार महीना")).toMatchObject({ months: 42, rent: 12_000 });
  });

  it("to whom, when it is said with the document", () => {
    expect(kinFacts("बेटे को मकान दान करना है")).toBe(true);
    expect(kinFacts("behan apna hissa chhod rahi hai")).toBe(true);
    expect(kinFacts("bhai dan patra ka kharcha batao")).toBeNull(); // only an address
    expect(kinFacts("पत्नी को दान")).toBe(true); // on the Act's list, with the daughter-in-law and grandchildren
    expect(kinFacts("bahu ko gift karna hai")).toBe(true);
    // A relative is not looked up as a place, though "मामा का बाजार" is one.
    expect(["damad ko makan gift karna hai", "मामा को प्लॉट दान करना है", "chacha ji ko zameen deni hai", "nana ko ghar dena hai"].map((t) => guideFacts(withoutDoc(t)).name)).toEqual([null, null, null, null]);
    expect(guideFacts("मामा का बाजार में दुकान").name).toBe("मामा बाजार");
    expect(kinFacts("chacha ki zameen bete ko")).toBeNull(); // two relations: asked
    expect(kinFacts("माता के मंदिर के पास प्लॉट दान")).toBeNull();
    expect(kinFacts("किसी और को दान करना है")).toBe(false);
  });

  it("other documents: the ready answer, with the office's phone when the cost is asked", async () => {
    expect(await world().say("mukhtarnama ka kharcha")).toContain("Advocate Fees: ऑफिस से पता चलेगी, फ़ोन 7898475648\nस्टाम्प और पंजीयन शुल्क: कागज़ देखकर स्टाफ बताएगा।");
    expect(await world().say("mukhtarnama banwana hai")).not.toContain("Advocate Fees");
    expect(await world().say("papa apni property mere naam karna chahte hai kitna kharcha lagega")).toContain('"दान पत्र का खर्च"');
  });

  it("the property said instead of the row's number is kept", async () => {
    const w = world();
    await w.say("सुदामापुरी का रेट");
    expect(await w.say("1500 वर्गफुट प्लॉट")).toContain("कॉर्नर");
    const many = world();
    await many.say("murar me registry ka kharcha plot");
    expect(await many.say("1200 sqft")).toContain("✅ नोट कर लिया।");
    expect(many.state()).toMatchObject({ step: "PICK", area: { value: 1200, unit: "sqft" } });
  });

  it("the small tools answer at once and leave an open question open", async () => {
    const w = world();
    await w.say("plot registry kharch");
    expect(await w.say("1 एकड़ में कितने वर्गफुट होते हैं")).toContain("43,560 वर्गफुट");
    expect(w.state()).toMatchObject({ mode: "guide", step: "NAME" });
    await w.say("सुदामापुरी", "1");
    expect(await w.say("सामने 30, पीछे 35, दाएँ 40, बाएँ 45 फुट")).toContain("कॉर्नर");
    expect(w.state()).toMatchObject({ area: { value: 1381.25, unit: "sqft" } });
  });
});

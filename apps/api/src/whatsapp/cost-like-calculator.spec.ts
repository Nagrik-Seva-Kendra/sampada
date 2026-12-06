import { DEFAULT_OFFICE_FEES } from "@sampada/shared";
import { describe, expect, it } from "vitest";
import { GUIDE_ASK_AMOUNT, guideFacts, guideNext, guideReply, mergeFacts } from "./guideline-chat.js";

const fees = DEFAULT_OFFICE_FEES;
const PLACE = "गंगा विहार वार्ड 60 में 257 वर्गमीटर का प्लॉट, कॉर्नर नहीं, बाउंड्री वॉल नहीं";

describe("registry cost = the office calculator's steps (place → property → amount)", () => {
  it("a cost question asks the deal amount after the property, then gives duty with the excess rule", () => {
    let t = guideNext(mergeFacts({ mode: "guide", step: "NAME", amount: null, forCost: true }, guideFacts(PLACE)), fees);
    expect(t.state?.step).toBe("PICK");
    t = guideReply(t.state!, "1", fees);
    expect(t.replies).toEqual([GUIDE_ASK_AMOUNT]);
    t = guideReply(t.state!, "60 लाख", fees);
    const a = t.replies.join("\n");
    expect(t.state).toBeNull();
    expect(a).toContain("गाइडलाइन मूल्य: ₹33,41,000");
    expect(a).toContain("ऊपर की राशि ₹26,59,000 पर 5.1%");
    expect(a).toContain("पुरुष / संयुक्त क्रेता 3% = ₹1,00,230"); // on the guideline value, not on ₹60 lakh
  });

  it("'नहीं' at the amount question: everything on the guideline value", () => {
    let t = guideNext(mergeFacts({ mode: "guide", step: "NAME", amount: null, forCost: true }, guideFacts(PLACE)), fees);
    t = guideReply(guideReply(t.state!, "1", fees).state!, "नहीं", fees);
    expect(t.replies.join("\n")).toContain("गाइडलाइन मूल्य: ₹33,41,000");
    expect(t.replies.join("\n")).not.toContain("रजिस्ट्री राशि");
  });

  it("a plain guideline question (not cost) never asks the amount", () => {
    let t = guideNext(mergeFacts({ mode: "guide", step: "NAME", amount: null }, guideFacts(PLACE)), fees);
    t = guideReply(t.state!, "1", fees);
    expect(t.state).toBeNull();
    expect(t.replies.join("\n")).toContain("गाइडलाइन मूल्य");
  });

  it("an amount given with the place is kept and not asked again", () => {
    let t = guideNext(mergeFacts({ mode: "guide", step: "NAME", amount: null, forCost: true }, guideFacts("")), fees);
    t = guideReply(t.state!, `40 लाख में, ${PLACE}`, fees);
    t = guideReply(t.state!, "1", fees);
    expect(t.state).toBeNull();
    expect(t.replies.join("\n")).toContain("रजिस्ट्री राशि: ₹40,00,000");
  });

  it("a bare '25' at the amount question is 25 lakh, said so", () => {
    let t = guideNext(mergeFacts({ mode: "guide", step: "NAME", amount: null, forCost: true }, guideFacts(PLACE)), fees);
    t = guideReply(guideReply(t.state!, "1", fees).state!, "25", fees);
    expect(t.replies[0]).toContain("₹25 लाख माना है");
  });
});

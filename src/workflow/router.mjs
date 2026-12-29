// W01 router: decide which branch an incoming message takes BEFORE any expensive step.
// Code classifier (lexicon scores per class, 0 đ). Confidence = top share of the scores, also
// penalised when the message's product disagrees with the policy's product. Below the threshold the
// message takes the fallback branch: a human intake queue. It is never guessed into a claim branch.
import { fold } from "../rag/text.mjs";

export const ROUTER_THRESHOLD = 0.6;

const LEX = {
  auto_claim: ["xe", "va cham", "dam", "quet", "lat", "do xe", "ngap", "thuy kich", "chay xe", "mat cap xe", "vo kinh", "kinh chan gio", "den pha", "can truoc", "can sau", "gara", "bao gia sua", "cot den", "xe tai", "xe may", "o to", "bai do", "hu den", "tran", "trom"],
  health_claim: ["nhap vien", "ra vien", "benh vien", "phong kham", "sot", "phau thuat", "dieu tri", "don thuoc", "hoa don vien phi", "bac si", "kham", "noi tru", "ngoai tru", "rang", "gay tay", "gay chan", "chan thuong", "om", "benh"],
  inquiry: ["cho toi hoi", "xin hoi", "cho hoi", "bao nhieu tien phi", "phi bao hiem", "gia han", "doi dia chi", "huy hop dong", "mua them", "can tu van", "xin tu van", "muon tu van", "thu tuc", "lam sao de", "dieu khoan nao", "co duoc khong", "the nao"],
};
// asking to be paid = a claim for the product the customer bought, even when the story is vague
const CLAIM_INTENT = /\b(de nghi|yeu cau|xin) (cong ty )?(boi thuong|thanh toan|chi tra)\b|\bbao ton that\b|\bhu hong\b/;
const INCIDENT_CUES = /\b(ngay|sang|toi|chieu|dem|hom qua|hom nay)\b.*\b(bi|da|xay ra)\b|\d{1,2}\/\d{1,2}/;

export function routeIntake(message, policy) {
  const t = ` ${fold(message).replace(/[^a-z0-9/ ]+/g, " ").replace(/\s+/g, " ")} `;
  const reasons0 = [];
  const score = Object.fromEntries(Object.entries(LEX).map(([k, words]) => [k, words.reduce((s, w) => s + (t.includes(` ${w} `) ? (w.includes(" ") ? 1.5 : 1) : 0), 0)]));
  if (CLAIM_INTENT.test(t) && policy) { score[`${policy.product}_claim`] += 1.5; reasons0.push("có ý định yêu cầu bồi thường"); }
  if (INCIDENT_CUES.test(t)) { score.auto_claim += score.auto_claim ? 1 : 0; score.health_claim += score.health_claim ? 1 : 0; }
  else score.inquiry += 0.5;
  const total = Object.values(score).reduce((a, b) => a + b, 0);
  const [best, bestScore] = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  let confidence = total ? bestScore / total : 0;
  const reasons = [`điểm: ${Object.entries(score).map(([k, v]) => `${k}=${v}`).join(", ")}`, ...reasons0];
  // the policy says which product this customer bought: a claim for the other product is suspicious
  const expected = policy ? `${policy.product}_claim` : null;
  if (expected && best.endsWith("_claim") && best !== expected) { confidence *= 0.5; reasons.push(`nội dung giống ${best} nhưng hợp đồng là ${policy.product}`); }
  if (total < 2) { confidence = Math.min(confidence, 0.4); reasons.push("quá ít tín hiệu để phân loại"); }
  const branch = confidence < ROUTER_THRESHOLD ? "human_intake" : best === "inquiry" ? "kb_answer" : "claim_pipeline";
  return { label: best, confidence: +confidence.toFixed(2), threshold: ROUTER_THRESHOLD, branch, reasons };
}

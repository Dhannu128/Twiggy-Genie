/**
 * Decides whether a message is a clear yes to an order summary, in English or Hinglish.
 * It is strict on purpose: "yes but make it two" is an edit, so it does not count.
 */
const YES = /(^|[^\p{L}])(yes|yep|yeah|yup|ok|okay|sure|confirm(ed)?|go ahead|do it|place (it|the order|order)|order (it|kar\s?do)|proceed|perfect|haan?|haa|ji|theek hai|thik hai|kar\s?do|bhej\s?do|mangwa\s?do|manga\s?do|chalega|pakka|हाँ|हां|ठीक है|कर दो)(?=$|[^\p{L}])/iu;
const NOT_YET = /(^|[^\p{L}])(no|nope|not|don'?t|but|instead|change|swap|replace|remove|add|wait|stop|cancel|rather|except|without|make it|nahi+n?|nahin|mat|ruko|lekin|badal|hata|नहीं|मत|रुको)(?=$|[^\p{L}])/iu;

export function isClearYes(message: string): boolean {
  if (/^\s*(👍|✅)\s*$/u.test(message)) return true;
  return message.length <= 80 && !message.includes("?") && YES.test(message) && !NOT_YET.test(message);
}

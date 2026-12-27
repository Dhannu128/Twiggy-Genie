/**
 * Decides whether a message is a clear yes to an order summary, in English, Hinglish or Hindi.
 * Every word must belong to a yes. Looking for a yes somewhere in the message is not enough:
 * "yes and a coke" is an edit, "I am allergic to nuts, yes" is a warning, and "haan do kar do" means "make it two".
 */
const YES = [
  "y", "ye+s+", "yep", "yeah?", "yah?", "yup", "ok", "okay", "alright", "all right", "sure", "fine", "done", "perfect", "correct", "absolutely", "of course", "proceed",
  "(?:i )?confirm(?:ed)?(?: it| order| (?:the|my|this) order)?", "let'?s (?:do it|go)", "book it",
  "go (?:ahead|for it)", "do it", "(?:that|it) is (?:fine|ok|okay|right|correct)", "that'?s (?:fine|ok|okay|right|correct)", "(?:looks|sounds) good",
  "place(?: it| order| (?:the|my|this) order)", "order (?:it|now)", "(?:(?:order|place) )?(?:kar|bhej|mangwa|manga|laga) (?:do|de|dijiye|dena)", "(?:order )?(?:kardo|karo|bhejo|mangwao)",
  "haa?n?(?:ji)?", "ji", "bilkul", "zaroor", "pakka", "chalega", "(?:theek|thik|sahi) hai",
  "हाँ", "हां", "हा", "जी", "बिल्कुल", "पक्का", "चलेगा", "(?:ठीक|सही) है", "(?:ऑर्डर )?(?:कर|भेज|मंगा|मंगवा) (?:दो|दीजिए|दें)",
  // The microphone writes English words in Hindi letters when it listens for Hindi.
  "यस", "येस", "ओके", "कन्फर्म",
].join("|");
/** Allowed around a yes, but no yes by themselves. */
const POLITE = "great|please|pls|plz|bhai|yaar|genie|now|and|then|order|you can|i want (?:it|this)|thanks|thank you|shukriya|dhanyavaad|भाई|यार|प्लीज़?|कृपया";
const ONLY_YES = new RegExp(`^(?:(?:${YES}|${POLITE}) )+$`, "u");
const SAYS_YES = new RegExp(`(?:^| )(?:${YES}) `, "u");
/** "Ha ha" is a laugh. "Haan haan" is a yes. */
const LAUGH = /(?:^| )(?:(?:ha|he) (?:ha|he) |हा हा )/;
/** "Ok thanks bhai" often ends a chat, so it is asked again. "Yes, thanks" is a yes. */
const POLITE_GOODBYE = new RegExp(`^(?=.*\\b(?:thanks|thank you|shukriya|dhanyavaad) )(?:(?:ok|okay|alright|all right|fine|sure|done|perfect|correct|ओके|${POLITE}) )+$`, "u");

export function isClearYes(message: string): boolean {
  if (message.includes("?")) return false;
  const words = message.normalize("NFC").toLowerCase().replace(/[👍✅👌]/gu, " yes ").replaceAll("’", "'").replace(/[^\p{L}\p{M}\p{N}']+/gu, " ").trim() + " ";
  return ONLY_YES.test(words) && SAYS_YES.test(words) && !POLITE_GOODBYE.test(words) && !LAUGH.test(words);
}

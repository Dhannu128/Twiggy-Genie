/** What the sky is doing at the user's address. */
export interface Weather { temperature: number; raining: boolean }

export type Sky = "rain" | "hot" | "cold" | "morning" | "day" | "evening" | "night";
export interface Moment { sky: Sky; title: string; reason: string; dishes: readonly string[] }

const HOT = 33;
const COLD = 16;

/** Not every city has every kitchen, so each list is longer than the screen needs. */
const BREAKFAST = ["Idli Sambar", "Masala Dosa", "Rava Upma", "Medu Vada", "Aloo Paratha", "Mysore Masala Dosa", "Chole Bhature", "Sprouts Chaat", "Millet Khichdi"];
const LUNCH = ["Veg Thali", "Lemon Rice", "Jeera Rice", "Hyderabadi Chicken Biryani", "Veg Dum Biryani", "Chole Bhature", "Fish Fry", "Dal Makhani", "Grilled Chicken Bowl", "Kadai Paneer", "Schezwan Fried Rice", "Masala Dosa"];
const SNACKS = ["Vada Pav", "Pani Puri", "Bhel Puri", "Dabeli", "Pav Bhaji", "Chicken Kathi Roll", "Medu Vada", "Sprouts Chaat", "Chilli Paneer", "Veg Manchurian", "Aloo Paratha"];
const DINNER = ["Paneer Butter Masala", "Butter Chicken", "Dal Makhani", "Veg Dum Biryani", "Mutton Biryani", "Kadai Paneer", "Veg Hakka Noodles", "Prawn Curry", "Rogan Josh", "Veg Thali", "Jeera Rice", "Masala Dosa"];
const LATE = ["Millet Khichdi", "Lemon Rice", "Quinoa Salad", "Idli Sambar", "Rava Upma", "Jeera Rice", "Sprouts Chaat", "Gulab Jamun", "Rasmalai", "Fruit Custard"];
const CRISP = ["Vada Pav", "Medu Vada", "Pav Bhaji", "Veg Manchurian", "Aloo Paratha", "Chicken Kathi Roll", "Fish Fry", "Chole Bhature", "Dabeli", "Chilli Paneer", "Masala Dosa", "Mysore Masala Dosa"];
const COOLING = ["Fruit Custard", "Rasmalai", "Sprouts Chaat", "Quinoa Salad", "Bhel Puri", "Lemon Rice", "Paneer Tikka Salad", "Pani Puri", "Grilled Chicken Bowl", "Idli Sambar"];
const WARMING = ["Dal Makhani", "Rogan Josh", "Mutton Biryani", "Butter Chicken", "Kadai Paneer", "Millet Khichdi", "Gulab Jamun", "Chettinad Chicken", "Paneer Butter Masala", "Idli Sambar", "Aloo Paratha"];

/**
 * What suits this hour and this weather, from a small table that anyone can read and argue with.
 * Weather wins over the clock, because rain changes what people crave more than the time does.
 */
export function momentFor(hour: number, weather: Weather | null): Moment {
  if (weather?.raining) return { sky: "rain", title: "For the rain", reason: `It is raining at your place, ${weather.temperature}°. Something hot and crisp?`, dishes: CRISP };
  if (weather && weather.temperature >= HOT) return { sky: "hot", title: "To cool down", reason: `It is ${weather.temperature}° at your place. Something light and cool?`, dishes: COOLING };
  if (weather && weather.temperature <= COLD) return { sky: "cold", title: "To warm up", reason: `It is ${weather.temperature}° at your place. Something warm and rich?`, dishes: WARMING };
  const outside = weather ? `, ${weather.temperature}° outside` : "";
  if (hour >= 5 && hour < 11) return { sky: "morning", title: "For breakfast", reason: `Good morning${outside}.`, dishes: BREAKFAST };
  if (hour >= 11 && hour < 16) return { sky: "day", title: "For lunch", reason: `Good afternoon${outside}.`, dishes: LUNCH };
  if (hour >= 16 && hour < 19) return { sky: "evening", title: "For chai time", reason: `Good evening${outside}.`, dishes: SNACKS };
  if (hour >= 19 && hour < 23) return { sky: "evening", title: "For dinner", reason: `Good evening${outside}.`, dishes: DINNER };
  return { sky: "night", title: "For a late bite", reason: `It is late${outside}. Something light, or something sweet?`, dishes: LATE };
}

/** The hour in India, whatever clock the server runs on. */
export const indiaHour = (now = new Date()) => Number(now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false })) % 24;

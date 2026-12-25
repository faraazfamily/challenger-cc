import { CountUp } from '../motion';

// A headline figure on the podium, a record card or an award card. Whole numbers and "12.34"
// rates count up once when they appear; anything else ("45*", "3/12") is shown exactly as it is.
// Presentation only: the number that ends up on screen is always the value passed in.
export default function StatNumber({ value }) {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return <CountUp value={value} />;
  if (typeof value === 'string' && /^\d{1,6}\.\d{2}$/.test(value)) return <CountUp value={value} decimals={2} />;
  return <>{value}</>;
}

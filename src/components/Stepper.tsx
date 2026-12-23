"use client";
import { Minus, Plus, X } from "lucide-react";

interface Props { name: string; quantity: number; busy: boolean; onQuantity: (quantity: number) => void }

/** How many of one dish. One less than one takes it off the thali. */
export function Stepper({ name, quantity, busy, onQuantity }: Props) {
  return (
    <span className="stepper">
      <button aria-label={quantity === 1 ? `Remove ${name}` : `One less ${name}`} disabled={busy} onClick={() => onQuantity(quantity - 1)}>{quantity === 1 ? <X /> : <Minus />}</button>
      <output aria-label={`${name}, quantity`}>{quantity}</output>
      <button aria-label={`One more ${name}`} disabled={busy} onClick={() => onQuantity(quantity + 1)}><Plus /></button>
    </span>
  );
}

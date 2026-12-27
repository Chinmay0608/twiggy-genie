export const FREE_DELIVERY_MIN_SUBTOTAL = 399;
export const STANDARD_DELIVERY_FEE = 29;
export const TAX_RATE = 0.05;

export interface OrderPricing {
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
}

export function calculatePricing(subtotal: number, itemCount: number): OrderPricing {
  if (itemCount <= 0) {
    return { subtotal: 0, delivery_fee: 0, taxes: 0, total: 0 };
  }
  const delivery_fee = subtotal >= FREE_DELIVERY_MIN_SUBTOTAL ? 0 : STANDARD_DELIVERY_FEE;
  const taxes = Math.round(subtotal * TAX_RATE);
  return {
    subtotal,
    delivery_fee,
    taxes,
    total: subtotal + delivery_fee + taxes,
  };
}

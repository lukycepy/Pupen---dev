export const EVENT_EXPENSE_CATEGORIES = ['venue', 'food', 'drinks', 'material', 'transport', 'marketing', 'performers', 'fees', 'other'] as const;
export type EventExpenseCategory = (typeof EVENT_EXPENSE_CATEGORIES)[number];

import Item from '../models/Item';

const { DEFAULT_CATEGORIES } = Item;

// The default categories in their usual order, then any others A–Z, with OTHERS kept last.
export function orderCategories(values: Iterable<string>): string[] {
  const all = new Set([...DEFAULT_CATEGORIES, ...values]);
  all.delete('');
  const extras = [...all].filter((value) => !DEFAULT_CATEGORIES.includes(value)).sort();
  const defaults = DEFAULT_CATEGORIES.filter((value) => value !== 'OTHERS');
  return [...defaults, ...extras, ...(all.has('OTHERS') ? ['OTHERS'] : [])];
}

// Category choices for Add Item and Edit Item: the default categories and every category an item
// has in any cost center (archived items too), so one typed in one warehouse is offered in all of them.
export async function categoryChoices(): Promise<string[]> {
  const used: string[] = await Item.distinct('category');
  return orderCategories(used.filter(Boolean));
}

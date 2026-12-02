/** One page of a list, in the format every list speaks. */
export interface Page<Item> {
  items: Item[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

// How the grid sorts and filters, with TanStack Table. Its rows are the saved values, so a row never moves while it is edited.
import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_equalsString,
  filterFn_includesString,
  filterFn_lessThanOrEqualTo,
  globalFilteringFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
} from '@tanstack/react-table'
import type { Row } from './variant-changes'

/** A saved variant and its place in the product's option order. */
type TableRow = Row & { position: number }

/** The parts of TanStack Table the grid uses. */
export const features = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
  filterFns: { includesString: filterFn_includesString, equalsString: filterFn_equalsString, lessThanOrEqualTo: filterFn_lessThanOrEqualTo },
})

const column = createColumnHelper<typeof features, TableRow>()
// The search box looks at names and SKUs only.
const searched = { sortFn: 'alphanumeric', enableGlobalFilter: true } as const
const number = { sortFn: 'basic', enableGlobalFilter: false } as const

/** The grid's columns. `position` is never shown: it is the order before a column is chosen. */
export const columns = column.columns([
  column.accessor('name', { header: 'Name', ...searched }),
  column.accessor('sku', { header: 'SKU', ...searched }),
  column.accessor('price', { header: 'Price', ...number }),
  column.accessor('totalStock', { header: 'Total stock', ...number }),
  column.accessor('left', { header: 'Left', ...number, filterFn: 'lessThanOrEqualTo' }),
  column.accessor('active', { header: 'Active', ...number, filterFn: 'equalsString' }),
  column.accessor('position', { ...number }),
])

/** The choices of the "Show" list, each with the column filter it stands for. */
export const shows = [
  { label: 'All', filters: [] },
  { label: 'Active', filters: [{ id: 'active', value: 'true' }] },
  { label: 'Switched off', filters: [{ id: 'active', value: 'false' }] },
  { label: 'Sold out', filters: [{ id: 'left', value: 0 }] },
]

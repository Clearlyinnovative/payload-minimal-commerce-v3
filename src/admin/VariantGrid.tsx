// The price and stock grid on a product's admin page. It is not part of the product's form: it saves variants itself,
// so it never marks the product as changed. What is typed is kept until its row is saved.
'use client'

import { Button, useConfig, useDocumentDrawer, useDocumentInfo } from '@payloadcms/ui'
import { functionalUpdate, useTable, type SortingState } from '@tanstack/react-table'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { z } from 'zod'
import './admin.css'
import type { PriceSettings } from './config'
import { useLeaveWarning } from './useLeaveWarning'
import { loadVariants, saveVariant } from './variant-api'
import { changesOf, optionPosition, type Draft, type Errors, type Field, type Row } from './variant-changes'
import { columns, features, shows } from './variant-table'
import { VariantRow } from './VariantRow'

const productData = z.object({ options: z.array(z.object({ name: z.string(), values: z.array(z.string()) })).nullish() })
const count = (number: number, word: string): string => `${number} ${word}${number === 1 ? '' : 's'}`

/** Payload's field component for a product's variants. Variants can only be listed once the product has been saved. */
export function VariantGrid({ decimals, min }: PriceSettings) {
  const { id, savedDocumentData, lastUpdateTime } = useDocumentInfo()
  const api = useConfig().config.routes.api

  const [rows, setRows] = useState<Row[]>()
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [errors, setErrors] = useState<Record<string, Errors>>({})
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState('')

  // Only the answer to the latest request is used.
  const request = useRef(0)
  const reload = useCallback(async () => {
    if (id === undefined) return
    const mine = ++request.current
    try {
      const loaded = await loadVariants(api, String(id))
      if (mine !== request.current) return
      setRows(loaded)
      setLoadFailed(false)
    } catch (error) {
      console.error('Loading the variants failed', error)
      if (mine === request.current) setLoadFailed(true)
    }
  }, [api, id])
  // A save of the product changes `lastUpdateTime`, and may have made variants.
  useEffect(() => void reload(), [reload, lastUpdateTime])

  const options = useMemo(() => productData.safeParse(savedDocumentData).data?.options ?? [], [savedDocumentData])
  const data = useMemo(() => (rows ?? []).map((row) => ({ ...row, position: optionPosition(options, row.options) })), [rows, options])

  // Until a column is chosen, and after a third click on one, rows are in option order.
  const [chosen, setChosen] = useState<SortingState>([])
  const sorting = chosen.length ? chosen : [{ id: 'position', desc: false }]
  const table = useTable({
    features,
    columns,
    data,
    getRowId: (row) => row.id,
    state: { sorting },
    onSortingChange: (updater) => setChosen(functionalUpdate(updater, sorting)),
    globalFilterFn: 'includesString',
    enableMultiSort: false,
    sortDescFirst: false,
  })

  const changes = (row: Row) => changesOf(row, drafts[row.id] ?? {}, { decimals, min })
  const changeCount = (rows ?? []).reduce((total, row) => total + changes(row).count, 0)
  useLeaveWarning(changeCount > 0, 'Your variant changes are not saved. Leave anyway?')

  const [open, setOpen] = useState<{ id: string }>()
  const [VariantDrawer, , { openDrawer }] = useDocumentDrawer({ collectionSlug: 'variants', id: open?.id })
  useEffect(() => {
    if (open) openDrawer()
  }, [open])

  function type<F extends Field>(rowId: string, field: F, value: Draft[F]) {
    setNote('')
    setDrafts((all) => ({ ...all, [rowId]: { ...all[rowId], [field]: value } }))
    setErrors((all) => ({ ...all, [rowId]: { ...all[rowId], [field]: undefined, row: undefined } }))
  }

  // Forgets the typing in these fields, unless `keep` says to hold on to it.
  function forget(rowId: string, fields: readonly Field[], keep: (field: Field, typed: Draft) => boolean) {
    setDrafts((all) => {
      const typed = all[rowId] ?? {}
      const now = { ...typed }
      for (const field of fields) if (!keep(field, typed)) delete now[field]
      return { ...all, [rowId]: now }
    })
  }

  // Typing that changes nothing is forgotten when the input is left.
  function leave(row: Row, field: Field) {
    forget(row.id, [field], (_, typed) => changesOf(row, { [field]: typed[field] }, { decimals, min }).count > 0)
  }

  // Saves every changed row, also rows that the search or the "Show" list is hiding.
  async function save() {
    if (saving || !changeCount) return
    setSaving(true)
    setNote('')
    let done = 0
    const failed: string[] = []
    for (const row of rows ?? []) {
      const typed = drafts[row.id] ?? {}
      const change = changes(row)
      if (!change.count) continue
      // A row with something unreadable is not sent at all.
      const result = Object.keys(change.errors).length ? { errors: change.errors } : await saveVariant(api, row.id, change.data)
      if (result.errors) {
        failed.push(row.id)
        setErrors((all) => ({ ...all, [row.id]: result.errors }))
        continue
      }
      done++
      setRows((all) => all?.map((old) => (old.id === row.id ? result.variant : old)))
      // What was typed while the request was under way is kept.
      forget(row.id, ['sku', 'price', 'totalStock', 'active'], (field, now) => now[field] !== typed[field])
      setErrors((all) => ({ ...all, [row.id]: {} }))
    }
    // A row that failed must be seen.
    const visible = new Set(table.getRowModel().rows.map((row) => row.id))
    if (failed.some((rowId) => !visible.has(rowId))) {
      table.setGlobalFilter('')
      table.setColumnFilters([])
    }
    const bad = failed.length ? `${count(failed.length, 'variant')} could not be saved. See the message on the row.` : ''
    setNote([done ? `${count(done, 'variant')} saved.` : '', bad].filter(Boolean).join(' '))
    setSaving(false)
  }

  // The grid sits inside the product's form, where Enter would save the product instead.
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
    event.preventDefault()
    if (event.target.type !== 'search') void save()
  }

  const shown = table.getRowModel().rows
  const show = shows.findIndex(({ filters }) => JSON.stringify(filters) === JSON.stringify(table.state.columnFilters))

  return (
    <section className="field-type variant-grid" aria-labelledby="variant-grid-title" onKeyDown={onKeyDown}>
      <h3 id="variant-grid-title">Variants</h3>
      {id === undefined ? (
        <p>Variants appear here after you save the product.</p>
      ) : (
        <>
          {loadFailed && (
            <p className="admin-error" role="alert">
              Could not load the variants.{' '}
              <button type="button" onClick={() => void reload()}>
                Try again
              </button>
            </p>
          )}
          {!rows ? (
            !loadFailed && <p role="status">Loading variants…</p>
          ) : (
            <>
              <div className="variant-grid__filters">
                <label>
                  Search name or SKU
                  <input type="search" value={table.state.globalFilter ?? ''} onChange={(event) => table.setGlobalFilter(event.target.value)} />
                </label>
                <label>
                  Show
                  <select value={show} onChange={(event) => table.setColumnFilters(shows[Number(event.target.value)]?.filters ?? [])}>
                    {shows.map(({ label }, index) => (
                      <option key={label} value={index}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <p role="status">
                  {shown.length} of {count(rows.length, 'variant')}
                </p>
              </div>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Photo</th>
                    {table
                      .getHeaderGroups()[0]
                      ?.headers.filter((header) => header.id !== 'position')
                      .map((header) => {
                        const direction = header.column.getIsSorted()
                        return (
                          <th key={header.id} scope="col" aria-sort={direction ? (direction === 'asc' ? 'ascending' : 'descending') : undefined}>
                            <button type="button" onClick={header.column.getToggleSortingHandler()}>
                              <table.FlexRender header={header} />
                              <span aria-hidden="true">{direction ? (direction === 'asc' ? ' ▲' : ' ▼') : ''}</span>
                            </button>
                          </th>
                        )
                      })}
                    <th scope="col">
                      <span className="variant-grid__hidden">Open the variant</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(({ original }) => (
                    <VariantRow
                      key={original.id}
                      variant={original}
                      draft={drafts[original.id] ?? {}}
                      errors={errors[original.id] ?? {}}
                      decimals={decimals}
                      onType={(field, value) => type(original.id, field, value)}
                      onLeave={(field) => leave(original, field)}
                      onOpen={() => setOpen({ id: original.id })}
                    />
                  ))}
                </tbody>
              </table>
              {!shown.length && <p>No variants match. Change the search, or choose All under Show.</p>}
              <div className="variant-grid__save">
                <Button type="button" disabled={saving || !changeCount} onClick={() => void save()} margin={false}>
                  {saving ? 'Saving…' : changeCount ? `Save variants (${count(changeCount, 'change')})` : 'Save variants'}
                </Button>
                <p role="status">{note}</p>
              </div>
            </>
          )}
        </>
      )}
      {open && <VariantDrawer onSave={() => void reload()} onDelete={() => void reload()} />}
    </section>
  )
}

"use client"

import * as React from "react"
import {
  ColumnDef,
  SortingState,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table"

import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

export interface ServerPagination {
  /** Zero-based page index. */
  pageIndex: number
  pageSize: number
  total: number
  onPageChange: (pageIndex: number) => void
}

interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[]
  data: TData[]
  /** Server-side paging: `data` is the current page only. */
  pagination: ServerPagination
  /** Server-side sorting state (one column at a time). */
  sorting: SortingState
  onSortingChange: (sorting: SortingState) => void
  /** Shown while the next page is loading (the previous page stays visible). */
  isFetching?: boolean
}

/**
 * The stories table. Sorting and paging happen on the server, so the table
 * renders exactly the page it is given and never holds the whole collection.
 */
export function DataTable<TData, TValue>({
  columns,
  data,
  pagination,
  sorting,
  onSortingChange,
  isFetching = false,
}: DataTableProps<TData, TValue>) {
  const pageCount = Math.max(1, Math.ceil(pagination.total / pagination.pageSize))

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    manualPagination: true,
    enableMultiSort: false,
    pageCount,
    state: {
      sorting,
      pagination: { pageIndex: pagination.pageIndex, pageSize: pagination.pageSize },
    },
    onSortingChange: (updater) => {
      onSortingChange(typeof updater === "function" ? updater(sorting) : updater)
    },
  })

  const first = pagination.total === 0 ? 0 : pagination.pageIndex * pagination.pageSize + 1
  const last = Math.min(pagination.total, (pagination.pageIndex + 1) * pagination.pageSize)

  return (
    <div>
      <div className="overflow-x-auto rounded-md border" aria-busy={isFetching}>
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const sorted = header.column.getIsSorted()
                  return (
                    <TableHead
                      key={header.id}
                      aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                    >
                      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody className={isFetching ? "opacity-60 transition-opacity" : undefined}>
            {table.getRowModel().rows?.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id} data-state={row.getIsSelected() && "selected"}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center text-muted-foreground">
                  No stories match these filters.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {pagination.total === 0 ? "No stories" : `Showing ${first}–${last} of ${pagination.total}`}
        </p>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">
            Page {pagination.pageIndex + 1} of {pageCount}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => pagination.onPageChange(pagination.pageIndex - 1)}
            disabled={pagination.pageIndex === 0 || isFetching}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => pagination.onPageChange(pagination.pageIndex + 1)}
            disabled={pagination.pageIndex + 1 >= pageCount || isFetching}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  )
}

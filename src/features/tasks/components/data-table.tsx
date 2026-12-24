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
import { ThemeArt } from "@/components/themes/theme-art";
import { PlusIcon } from "lucide-react";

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
  /** Whether any filter is on, for the empty message (QA-16). */
  isFiltered?: boolean
  /** Offered in the empty state when the user may create stories. */
  onCreate?: () => void
}

/**
 * The stories table. Sorting and paging happen on the server, so the table
 * renders exactly the page it is given and never holds the whole collection.
 */
// The row menu stays reachable when a narrow screen scrolls the table sideways.
const STICKY_ACTIONS = "sticky right-0 z-[1] bg-card shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.18)]";

export function DataTable<TData, TValue>({
  columns,
  data,
  pagination,
  sorting,
  onSortingChange,
  isFetching = false,
  isFiltered = false,
  onCreate,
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
                      className={header.column.id === "actions" ? STICKY_ACTIONS : undefined}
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
                    <TableCell key={cell.id} className={cell.column.id === "actions" ? STICKY_ACTIONS : undefined}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-muted-foreground">
                  {/* Pinned to the visible part of a wide, scrolled table, so phones see it too. */}
                  <div className="sticky left-0 w-full max-w-[calc(100vw-5rem)] text-center">
                    <ThemeArt slot="empty" />
                    {isFiltered ? (
                      "No stories match these filters."
                    ) : (
                      <span className="flex flex-col items-center gap-2">
                        No stories yet.
                        {onCreate && (
                          <Button size="sm" onClick={onCreate}>
                            <PlusIcon className="mr-1 size-4" aria-hidden />
                            Create a story
                          </Button>
                        )}
                      </span>
                    )}
                  </div>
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

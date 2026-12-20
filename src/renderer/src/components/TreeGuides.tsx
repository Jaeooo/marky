/**
 * Branch lines in the left padding of a tree row, like a worktree graph. One 12px column per
 * level: `continues[c]` says whether the branch at that level goes on below this row. The last
 * column is the row's own branch: an elbow into the label, a tee when siblings follow.
 */
export default function TreeGuides({ continues }: { continues: boolean[] }): JSX.Element | null {
  if (continues.length === 0) return null
  const own = continues.length - 1
  return (
    <span className="tree-guides" aria-hidden="true">
      {continues.map((more, column) => (
        <span
          key={column}
          className={`tree-col ${more ? '' : column === own ? 'tree-col--end' : 'tree-col--none'} ${
            column === own ? 'tree-col--elbow' : ''
          }`}
        />
      ))}
    </span>
  )
}

/**
 * For a flat list of levels (a table of contents): for each row, whether the branch at each
 * level below the top goes on, i.e. a later row at that level follows before the branch closes.
 */
export function outlineGuides(levels: number[]): boolean[][] {
  const top = Math.min(...levels)
  const depths = levels.map((level) => level - top)
  return depths.map((depth, row) =>
    Array.from({ length: depth }, (_, column) => {
      for (let next = row + 1; next < depths.length; next++) {
        if (depths[next] <= column + 1) return depths[next] === column + 1
      }
      return false
    })
  )
}

/** Left padding of a row at `depth`: the row inset plus one indent step per level. */
export const treeIndent = (depth: number): string =>
  `calc(var(--sidebar-row-inset) + ${depth} * var(--tree-indent))`

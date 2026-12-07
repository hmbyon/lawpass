'use client'

interface FilterChipsProps<T extends string> {
  options: T[]
  selected: T[]
  onChange: (selected: T[]) => void
  single?: boolean
  // 실제 데이터가 있는 항목. 넘기면 여기 없는 항목은 선택 자체가 막힌다
  // (선택 = 필터 적용이므로, 데이터 없는 값을 선택하면 결과가 0문제가 된다)
  available?: T[]
  centered?: boolean
  // 아무 항목도 명시적으로 고르지 않아 "전체 포함"으로 동작하는 상태.
  // 칩은 전부 선택된 것처럼 보이되 selected 는 비어 있는 그대로다 — 여기서 하나를 누르면
  // 보통 토글 버튼처럼 "그 하나를 끄기"로 받아들여, 누른 것만 빠지고 나머지는 선택된 채
  // 남는 실제 선택으로 넘어간다 (필터 로직은 손대지 않는다)
  allImplied?: boolean
  // 맨 앞에 '전체' 칩을 둔다. 아무것도 안 골랐을 때(=전체 표시) 이 칩만 켜져 있고,
  // 누르면 고른 것을 모두 푼다. 다른 칩을 누르면 꺼진다. 기본은 꺼져 있어 다른 화면은 그대로다
  withAll?: boolean
}

export function FilterChips<T extends string>({
  options,
  selected,
  onChange,
  single = false,
  available,
  centered = false,
  allImplied = false,
  withAll = false,
}: FilterChipsProps<T>) {
  function selectable(opt: T) {
    return !available || available.includes(opt)
  }

  function toggle(opt: T) {
    if (!selectable(opt)) return // 데이터 없는 항목은 선택되지 않는다
    // 전체 포함 상태에서는 칩이 죄다 보라(=켜진 것처럼) 보인다. 그중 하나를 누르면
    // 보통 토글 버튼처럼 "그 하나를 끈다"로 받아들이는 게 자연스럽다 — 누른 것만 빠지고
    // (데이터 없어 애초에 안 켜져 보이던 항목은 빼고) 나머지는 그대로 선택된 채 남는다
    if (allImplied) {
      onChange(options.filter((o) => o !== opt && selectable(o)))
      return
    }
    if (single) {
      onChange(selected.includes(opt) ? [] : [opt])
      return
    }
    if (selected.includes(opt)) {
      onChange(selected.filter((s) => s !== opt))
    } else {
      onChange([...selected, opt])
    }
  }

  return (
    <div className={`flex flex-wrap gap-2 ${centered ? 'justify-center' : ''}`}>
      {withAll && (
        <button
          onClick={() => onChange([])}
          className={`px-3 py-1 rounded-full text-xs font-medium transition-all border ${
            selected.length === 0
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-muted text-muted-foreground border-border hover:border-primary/50'
          }`}
        >
          전체
        </button>
      )}
      {options.map((opt) => {
        const canSelect = selectable(opt)
        // 데이터가 없는 항목은 전체 포함 상태에서도 회색이다 — 결과에 아무것도 안 보태므로
        const active = selected.includes(opt) || (allImplied && canSelect)
        return (
          <button
            key={opt}
            onClick={() => toggle(opt)}
            title={canSelect ? undefined : '해당하는 문제가 아직 없습니다'}
            // 선택됨 = 진한 보라, 그 외에는 모두 회색 (중간 단계 없음)
            className={`px-3 py-1 rounded-full text-xs font-medium transition-all border ${
              active
                ? 'bg-primary text-primary-foreground border-primary'
                : canSelect
                  ? 'bg-muted text-muted-foreground border-border hover:border-primary/50'
                  : 'bg-muted text-muted-foreground/50 border-border cursor-not-allowed'
            }`}
          >
            {opt}
          </button>
        )
      })}
    </div>
  )
}

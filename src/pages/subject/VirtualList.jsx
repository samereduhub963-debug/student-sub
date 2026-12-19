import { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { cn } from '@/lib/utils';

/**
 * Lazy-loaded virtual list for long note / chat collections.
 * Only mounted when a list is long enough to benefit from windowing.
 */
export default function VirtualList({ items = [], estimateSize = 86, renderItem, className, itemKey }) {
  const parentRef = useRef(null);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateSize,
    overscan: 5,
  });
  return (
    <div ref={parentRef} className={cn('overflow-y-auto', className)}>
      <div style={{ height: virtualizer.getTotalSize(), width: '100%', position: 'relative' }}>
        {virtualizer.getVirtualItems().map((v) => {
          const item = items[v.index];
          return (
            <div
              key={itemKey ? itemKey(item, v.index) : item.id || v.index}
              data-index={v.index}
              ref={virtualizer.measureElement}
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${v.start}px)` }}
            >
              <div className="pb-2">{renderItem(item, v.index)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

import { Fragment, type DragEventHandler, type ReactElement, type ReactNode } from "react";

type DropTarget = {
  className: string;
  onDragOver: DragEventHandler<HTMLDivElement>;
  onDrop: DragEventHandler<HTMLDivElement>;
};

/** Only plain placeholders are independent of the current editor callbacks. */
export function createRowSlots() {
  const slots: { height: number; node: ReactElement }[] = [];
  return (index: number, height: number, header: ReactNode, target?: DropTarget) => {
    const reusable = !header && !target;
    if (reusable && slots[index]?.height === height) return slots[index].node;

    const node = (
      <Fragment key={index}>
        {header}
        <div data-line={index} className={`ttml-line-slot${target?.className ?? ""}`}
          onDragOver={target?.onDragOver} onDrop={target?.onDrop} style={{ height }} />
      </Fragment>
    );
    if (reusable) slots[index] = { height, node };
    return node;
  };
}

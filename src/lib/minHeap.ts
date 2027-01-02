/**
 * The cheapest thing first. Of several that cost the same it is the one with
 * the lowest `turn`: a search that numbers what it finds goes on in the order
 * it found it, always the same way.
 */
export class MinHeap<T> {
  private items: { cost: number; turn: number; value: T }[] = [];

  get size(): number {
    return this.items.length;
  }

  push(cost: number, turn: number, value: T): void {
    const { items } = this;
    const item = { cost, turn, value };
    let i = items.length;
    items.push(item);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!before(item, items[up])) break;
      items[i] = items[up];
      i = up;
    }
    items[i] = item;
  }

  pop(): T | undefined {
    const { items } = this;
    const first = items[0];
    const last = items.pop();
    if (!first || !last || items.length === 0) return first?.value;
    let i = 0;
    for (;;) {
      let next = 2 * i + 1;
      if (next >= items.length) break;
      if (next + 1 < items.length && before(items[next + 1], items[next])) next++;
      if (!before(items[next], last)) break;
      items[i] = items[next];
      i = next;
    }
    items[i] = last;
    return first.value;
  }
}

const before = (a: { cost: number; turn: number }, b: { cost: number; turn: number }) =>
  a.cost < b.cost || (a.cost === b.cost && a.turn < b.turn);

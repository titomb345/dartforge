import { useChatContext } from '../contexts/ChatContext';
import { NAME_COLORS } from '../lib/chatView';
import { cn } from '../lib/cn';

/** The color a person's name has everywhere, from a small palette */
export function NameColorPicker({ name, current }: { name: string; current?: string }) {
  const { nameColors, pickNameColor } = useChatContext();
  return (
    <div className="px-2 py-1">
      <div className="flex items-center justify-between text-text-dim text-[9.5px]">
        Color of {name}
        {nameColors.picked[name.toLowerCase()] && (
          <button
            onClick={() => pickNameColor(name, null)}
            className="hover:text-text-primary cursor-pointer"
          >
            Undo
          </button>
        )}
      </div>
      <div className="flex justify-between mt-1">
        {NAME_COLORS.map((color) => (
          <button
            key={color}
            title={`Always show ${name} in this color`}
            onClick={() => pickNameColor(name, color)}
            className={cn(
              'w-3.5 h-3.5 rounded-full cursor-pointer hover:scale-125 transition-transform',
              current === color && 'ring-1 ring-white ring-offset-1 ring-offset-black'
            )}
            style={{ background: color }}
          />
        ))}
      </div>
    </div>
  );
}

'use client';
import { Dialog, Kbd } from './ui';

const GROUPS: { title: string; items: [string[], string][] }[] = [
  { title: 'Navigate', items: [[['j'], 'Older conversation'], [['k'], 'Newer conversation'], [['Enter', 'o'], 'Open conversation'], [['Esc'], 'Back to list / close'], [['/'], 'Search'], [['g', 'i'], 'Go to Inbox']] },
  { title: 'Act', items: [[['e'], 'Archive'], [['#'], 'Delete'], [['s'], 'Star / unstar'], [['u'], 'Mark as unread'], [['Shift', 'i'], 'Mark as read'], [['x'], 'Select conversation']] },
  { title: 'Write', items: [[['c'], 'Compose'], [['r'], 'Reply'], [['a'], 'Reply all'], [['f'], 'Forward'], [['⌘', 'Enter'], 'Send (in compose)']] },
  { title: 'Help', items: [[['?'], 'Show this help']] },
];

export default function ShortcutHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Keyboard shortcuts" description="Shortcuts work when you’re not typing in a field." width={640}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5">
        {GROUPS.map((g) => (
          <section key={g.title}>
            <h3 className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#C3A16A] mb-2">{g.title}</h3>
            <dl className="space-y-1.5">
              {g.items.map(([keys, label]) => (
                <div key={label} className="flex items-center gap-3">
                  <dt className="flex-1 text-[13px] text-slate-600">{label}</dt>
                  <dd className="flex items-center gap-1">{keys.map((k, i) => <Kbd key={i}>{k}</Kbd>)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

import * as Dialog from "@radix-ui/react-dialog";
import { BookOpen, Medal, ChevronRight, LayoutGrid, X, type LucideIcon } from "lucide-react";
import { CHILD_NAV } from "@/lib/childCopy";
import { useGuidePreferences } from "./GuidePreferences";

interface Activity {
  label: string;
  icon: LucideIcon;
  open: () => void;
}

export function LibraryDock({ activities, onProgress }: { activities: Activity[]; onProgress: () => void }) {
  const { language } = useGuidePreferences();
  const labels = CHILD_NAV[language];
  return (
    <nav className="library-dock" lang={language} aria-label={labels.library}>
      <a href="#bookshelf" className="dock-current"><BookOpen aria-hidden="true" />{labels.books}</a>
      <Dialog.Root>
        <Dialog.Trigger asChild><button className="dock-activities"><LayoutGrid aria-hidden="true" />{labels.activities}</button></Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="room-scrim" />
          <Dialog.Content className="room-sheet" aria-describedby={undefined}>
            <div className="sheet-heading">
              <Dialog.Title>{labels.rewards}</Dialog.Title>
              <Dialog.Close className="round-control" aria-label={labels.close}><X size={18} /></Dialog.Close>
            </div>
            <div className="library-activities">{activities.map(({ label, icon: Icon, open }) => (
              <Dialog.Close asChild key={label}><button onClick={open}><Icon size={19} aria-hidden="true" />{label}<ChevronRight size={15} aria-hidden="true" /></button></Dialog.Close>
            ))}</div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <button className="dock-progress" aria-haspopup="dialog" onClick={onProgress}><Medal aria-hidden="true" />{labels.progress}</button>
    </nav>
  );
}

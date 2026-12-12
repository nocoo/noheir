import {
  CommandPalette as BasaltCommandPalette,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@nocoo/basalt";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { ModalClose } from "@/components/shared/ui-primitives";
import { NAV_GROUPS } from "@/lib/navigation";

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  return (
    <BasaltCommandPalette open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="搜索页面或功能..." className="pr-10" />
      <CommandList>
        <CommandEmpty>未找到匹配结果</CommandEmpty>
        {NAV_GROUPS.map((group, i) => (
          <div key={group.label}>
            {i > 0 && <CommandSeparator />}
            <CommandGroup heading={group.label}>
              {group.items.map((item) => (
                <CommandItem
                  key={item.href}
                  value={`${group.label} ${item.label}`}
                  onSelect={() => {
                    setOpen(false);
                    navigate(item.href);
                  }}
                >
                  <item.icon className="mr-2 size-4" />
                  {item.label}
                </CommandItem>
              ))}
            </CommandGroup>
          </div>
        ))}
      </CommandList>
      <ModalClose />
    </BasaltCommandPalette>
  );
}

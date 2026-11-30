/** @jsxImportSource react */
import { useEffect, ReactNode } from "react";
import { ParentProps } from "@aicraft/ui/react";
import { createStore, mutate } from "@aicraft/ui/state"
import { useStoreOnce } from "@aicraft/ui/state/react"
import { liveStore } from "@/runtime/persistence/live-store";
import { Button } from "@aicraft/ui/button";
import { useLanguage } from "@/runtime/i18n/language";
import { DrawerContext } from "@aicraft/aix/gui/host"
import { MobileDrawer, MobileDrawerClose, MobileDrawerContent, MobileDrawerLabel } from "./mobile-drawer";
import "./mobile-panel-drawer.css"
type DrawerView = {
  title: string;
  content: ReactNode;
  trigger: HTMLElement;
};
export function MobilePanelDrawer(props: ParentProps<{
  title: string;
  hideHeader?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onContentPresentChange?: (present: boolean) => void;
  initialFocus?: () => HTMLElement | undefined;
  returnFocus?: () => HTMLElement | undefined;
}>) {
  const language = useLanguage();
  const storeRef = useStoreOnce(() =>
    createStore<{
      view?: DrawerView;
    }>({}),
  );
  const store = liveStore(storeRef);
  useEffect(() => {
    if (props.open) mutate(storeRef, (d) => {
      d.view = undefined;
    });
  }, [props.open]);
  const navigation = {
    close: () => props.onOpenChange(false),
    open: (view: DrawerView) =>
      mutate(storeRef, (d) => {
        d.view = view;
      }),
    back: () => {
      const trigger = storeRef.getState().view?.trigger;
      mutate(storeRef, (d) => {
        d.view = undefined;
      });
      trigger?.focus();
    }
  };
  return <DrawerContext.Provider value={navigation}>
      <MobileDrawer
        open={props.open}
        onOpenChange={props.onOpenChange}
        onContentPresentChange={props.onContentPresentChange}
        initialFocus={props.initialFocus}
        returnFocus={props.returnFocus}
      >
        <MobileDrawerContent>
          <div data-slot="mobile-panel" data-corvu-no-drag>
            {!props.hideHeader ? <div data-slot="mobile-panel-header">
                <MobileDrawerLabel>{store.view?.title ?? props.title}</MobileDrawerLabel>
                <MobileDrawerClose data-slot="mobile-panel-close" aria-label={language.t("common.close")}>
                  <Button variant="ghost">{language.t("common.close")}</Button>
                </MobileDrawerClose>
              </div> : <MobileDrawerLabel className="sr-only">{store.view?.title ?? props.title}</MobileDrawerLabel>}
            <div data-slot="mobile-panel-content">
              <div hidden={!!store.view}>{props.children}</div>
              {store.view && <>
                  <Button variant="ghost" icon="arrow-left" className="mb-2 !justify-start" aria-label={language.t("common.goBack")} onClick={navigation.back}>
                    {props.title}
                  </Button>
                  {store.view.content}
                </>}
            </div>
          </div>
        </MobileDrawerContent>
      </MobileDrawer>
    </DrawerContext.Provider>;
}
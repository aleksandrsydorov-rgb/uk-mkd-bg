export type DesignTranslate = (key: string, vars?: Record<string, string | number>) => string;

/**
 * Bridge from universal app → design pack.
 * Slot callbacks register DOM nodes; host uses createPortal (keeps I18n context).
 */
export type DesignBridge = {
  t: DesignTranslate;
  cabinetHref: string;
  cabinetLabel: string;
  onLoginSlot: (el: HTMLElement | null) => void;
  onFooterSlot: (el: HTMLElement | null) => void;
  onLangSlotDesktop: (el: HTMLElement | null) => void;
  onLangSlotMobile: (el: HTMLElement | null) => void;
};

export type DesignMountApi = {
  update: (bridge: DesignBridge) => void;
  unmount: () => void;
};

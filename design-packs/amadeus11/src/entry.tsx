import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AmadeusLanding } from './AmadeusLanding';
import type { DesignBridge, DesignMountApi } from './bridge';

function mount(rootEl: HTMLElement, bridge: DesignBridge): DesignMountApi {
  const root: Root = createRoot(rootEl);
  let current = bridge;

  const render = () => {
    root.render(createElement(AmadeusLanding, { bridge: current }));
  };
  render();

  return {
    update(next: DesignBridge) {
      current = next;
      render();
    },
    unmount() {
      root.unmount();
    },
  };
}

declare global {
  interface Window {
    DomControlDesign?: { mount: typeof mount };
  }
}

const api = { mount };
if (typeof window !== 'undefined') {
  window.DomControlDesign = api;
}

export default api;

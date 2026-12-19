import type { Directive } from 'vue';
import Tooltip from 'primevue/tooltip';

interface PrimeTooltipElement extends HTMLElement {
    $_ptooltipId?: string | null;
    $_ptooltipIdAttr?: string;
}

/**
 * Removes any PrimeVue tooltip DOM node created for a specific host element.
 */
export function removeElementTooltip(el: HTMLElement | null | undefined): void {
    if (!el) {
        return;
    }
    const target = el as PrimeTooltipElement;
    const ids = new Set<string>();
    if (target.$_ptooltipId) {
        ids.add(target.$_ptooltipId);
    }
    if (target.$_ptooltipIdAttr) {
        ids.add(target.$_ptooltipIdAttr);
    }
    ids.forEach((id) => {
        // Use querySelectorAll in case PrimeVue created duplicate elements with the same id
        document.querySelectorAll(`[id="${CSS.escape(id)}"]`).forEach((node) => {
            if (node.classList.contains('p-tooltip')) {
                node.remove();
            }
        });
    });
    target.$_ptooltipId = null;
}

/**
 * Removes all PrimeVue tooltip overlays currently attached to document.body.
 */
export function clearAllTooltips(): void {
    document.querySelectorAll('body > .p-tooltip[role="tooltip"]').forEach((node) => {
        node.remove();
    });
}

/**
 * Wraps PrimeVue's Tooltip directive to prevent orphaned tooltips left on document.body
 * when a hovered element becomes disabled (e.g. Button :loading), updates to a falsy value,
 * or unmounts while PrimeVue's 0ms show timer is still queued.
 */
export const SafeTooltip: Directive = {
    created(el, binding, vnode, prevVnode) {
        Tooltip.created?.(el, binding, vnode, prevVnode);
    },
    beforeMount(el, binding, vnode, prevVnode) {
        Tooltip.beforeMount?.(el, binding, vnode, prevVnode);
    },
    mounted(el, binding, vnode, prevVnode) {
        Tooltip.mounted?.(el, binding, vnode, prevVnode);
    },
    beforeUpdate(el, binding, vnode, prevVnode) {
        Tooltip.beforeUpdate?.(el, binding, vnode, prevVnode);
    },
    updated(el, binding, vnode, prevVnode) {
        const isDisabled =
            (el as HTMLButtonElement).disabled === true ||
            el.getAttribute('disabled') !== null ||
            el.getAttribute('aria-disabled') === 'true';
        if (!binding.value || isDisabled) {
            removeElementTooltip(el);
        }
        Tooltip.updated?.(el, binding, vnode, prevVnode);
    },
    beforeUnmount(el, binding, vnode, prevVnode) {
        removeElementTooltip(el);
        Tooltip.beforeUnmount?.(el, binding, vnode, prevVnode);
    },
    unmounted(el, binding, vnode, prevVnode) {
        Tooltip.unmounted?.(el, binding, vnode, prevVnode);
        removeElementTooltip(el);
        // Catch any 0ms delayed Tooltip.show() timer that fires right after unmount
        setTimeout(() => {
            removeElementTooltip(el);
        }, 0);
    },
};

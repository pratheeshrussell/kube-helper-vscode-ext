export const ThemeManager = {
    setTheme: (themeKind: string | number) => {
        const kind = String(themeKind);
        const root = document.getElementsByTagName('html')[0];
        if (kind === '2' || kind === '3') {
            root.classList.add('dark-kube');
        } else {
            root.classList.remove('dark-kube');
        }
    }
};

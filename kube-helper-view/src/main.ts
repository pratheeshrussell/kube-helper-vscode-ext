import './utils/timeAgo';
import { createApp } from 'vue';
import './style.css'
import App from './App.vue'
import PrimeVue from 'primevue/config';
import ToastService from 'primevue/toastservice';
import { BluePreset } from './utils/themePreset';
import router from './Router';
import { loadPrimeComponents } from './utils/loadComponents';

const app = createApp(App);
app.use(router);
app.use(ToastService);
app.use(PrimeVue, 
{
    theme: {
        preset: BluePreset,
        options: {
            darkModeSelector: '.dark-kube',
            
        }
    }
});

loadPrimeComponents(app);

app.mount('#kube-helper-app')

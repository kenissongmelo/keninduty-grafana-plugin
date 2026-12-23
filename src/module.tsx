import { AppPlugin } from '@grafana/data';
import App from './components/App/App';
import AppConfig from './components/AppConfig/AppConfig';

// Everything ships in module.js. Grafana serves only the files that existed
// when it started, so lazy chunks break when the plugin is updated in place.
export const plugin = new AppPlugin<{}>().setRootPage(App).addConfigPage({
  title: 'Configuration',
  icon: 'cog',
  body: AppConfig,
  id: 'configuration',
});

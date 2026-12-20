import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'cloudflare/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];

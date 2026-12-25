import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import babelParser from "@babel/eslint-parser";

/**
 * ESLint flat config。
 * TS/TSX 解析走 Babel parser：typescript-eslint 当前 peer 上限 TS <6.1，
 * 本仓 TS 7.1 装它会让 CI 的 npm ci 因 peer 冲突失败；等上游支持 TS7 再切回。
 * 类型检查仍由 tsc -b 把关，这里只管代码规范 + react-hooks 两条核心规则。
 */
export default [
  {
    ignores: ["dist/**", "android/**", "node_modules/**", "public/**"],
  },
  js.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}", "tests/**/*.ts"],
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: {
          parserOpts: { plugins: ["typescript", "jsx"] },
        },
        ecmaVersion: "latest",
        sourceType: "module",
      },
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
      // Babel parser 不做 TS 类型作用域分析，no-undef/no-unused-vars 会把
      // 类型引用误报成未定义/未用；这两项由 tsc strict +
      // noUnusedLocals/noUnusedParameters 把关（build 必跑），此处关闭。
      "no-undef": "off",
      "no-unused-vars": "off",
      // JSX 文案里的全角空格是中文排版（「要点」后全角空格），不是误输入。
      "no-irregular-whitespace": ["error", { skipJSXText: true }],
    },
  },
  {
    files: ["scripts/**/*.mjs", "eslint.config.js", "vite.config.ts", "capacitor.config.ts"],
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: { parserOpts: { plugins: ["typescript"] } },
        ecmaVersion: "latest",
        sourceType: "module",
      },
      globals: { ...globals.node },
    },
    rules: {
      // 同上：类型引用由 tsc 把关，Babel parser 会误报。
      "no-undef": "off",
      "no-unused-vars": "off",
    },
  },
];

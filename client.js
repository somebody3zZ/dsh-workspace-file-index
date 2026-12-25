window.__ModuleLoader__.load({
  id: 'dsh-plugin-workspace-file-index',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const {
      useCallback,
      useEffect,
      useMemo,
      useRef,
      useState,
      useSyncExternalStore,
    } = React

    const PACKAGE_NAME = 'dsh-plugin-workspace-file-index'
    const NS = 'workspaceFileIndex'
    const PANEL_ID = PACKAGE_NAME + ':workspace-index'
    const STORAGE_KEY = 'dsh.created.workspace-file-index.v1'

    const EN = {
      panel: 'Workspace file index',
      treeAria: 'Workspace files',
      readonly: 'Read-only',
      loading: 'Loading folder…',
      loadingWorkspace: 'Loading workspace…',
      emptyFolder: 'This folder is empty.',
      truncated: 'Some entries are not shown because this folder is too large.',
      retry: 'Retry',
      errorNotFound: 'This folder no longer exists.',
      errorOutside: 'This folder is outside the current workspace.',
      errorNotDirectory: 'This path is not a folder.',
      errorGeneric: 'Could not read this folder.',
      noWorkspace: 'No workspace is available.',
      noSession: 'Open a session in this workspace to browse its files.',
      other: 'This item cannot be previewed.',
      openFailed: 'Could not open this file in the preview.',
      openTimeout: 'The conversation did not become ready for the preview.',
      hint: 'Select a file to open it in the right-side preview; double-click a file to close its preview. The tree is read-only.',
      closeFailed: 'Could not close this preview.',
    }

    const ZH = {
      panel: '工作区文件索引',
      treeAria: '工作区文件',
      readonly: '只读',
      loading: '正在加载文件夹…',
      loadingWorkspace: '正在加载工作区…',
      emptyFolder: '此文件夹为空。',
      truncated: '文件夹内容较多，部分条目未显示。',
      retry: '重试',
      errorNotFound: '该文件夹已不存在。',
      errorOutside: '该文件夹不在当前工作区内。',
      errorNotDirectory: '该路径不是文件夹。',
      errorGeneric: '无法读取该文件夹。',
      noWorkspace: '当前没有可用的工作区。',
      noSession: '请在这个工作区中打开一个会话来浏览文件。',
      other: '此项目无法预览。',
      openFailed: '无法在预览中打开此文件。',
      openTimeout: '对话尚未准备好显示预览。',
      hint: '单击文件会在右侧预览中打开；双击文件可关闭它的预览。此文件树为只读。',
      closeFailed: '无法关闭此预览。',
    }

    const EMPTY_STRING_LIST = Object.freeze([])
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
    const WINDOWS_ROOT = /^[A-Za-z]:\//
    const UNC_ROOT = /^\/\//

    function normalizeRoot(value) {
      if (typeof value !== 'string' || value.length === 0) return ''
      let path = value.replace(/\\/g, '/')
      if (/^\/+$/.test(path)) return '/'
      if (/^[A-Za-z]:\/+$/.test(path)) return path.slice(0, 2) + '/'
      path = path.replace(/\/+$/, '')
      if (/^[A-Za-z]:$/.test(path)) return path + '/'
      return path
    }

    function rootKeyOf(root, relative) {
      return root.endsWith('/') ? root + relative : root + '/' + relative
    }

    function parentPathOf(path, root) {
      if (path === root) return null
      const base = root.endsWith('/') ? root : root + '/'
      if (!path.startsWith(base)) return null
      const rest = path.slice(base.length)
      const cut = rest.lastIndexOf('/')
      return cut < 0 ? root : base + rest.slice(0, cut)
    }

    function relativePathOf(root, path) {
      if (path === root) return ''
      const base = root.endsWith('/') ? root : root + '/'
      return path.startsWith(base) ? path.slice(base.length) : null
    }

    function rootsEqual(left, right) {
      const a = normalizeRoot(left)
      const b = normalizeRoot(right)
      if (a === '' || b === '') return false
      if (WINDOWS_ROOT.test(a) || UNC_ROOT.test(a)) return a.toLowerCase() === b.toLowerCase()
      return a === b
    }

    function baseName(path) {
      const normalized = normalizeRoot(path)
      const parts = normalized.split('/').filter(Boolean)
      return parts.length > 0 ? parts[parts.length - 1] : normalized
    }

    function emptyPrefs() {
      return { version: 1, lastRoot: '', expandedByRoot: {} }
    }

    function sanitizePrefs(value) {
      const result = emptyPrefs()
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return result
      if (typeof value.lastRoot === 'string') result.lastRoot = normalizeRoot(value.lastRoot)
      const source = value.expandedByRoot
      if (source === null || typeof source !== 'object' || Array.isArray(source)) return result
      for (const key of Object.keys(source)) {
        const list = source[key]
        const root = normalizeRoot(key)
        if (root === '' || !Array.isArray(list)) continue
        const seen = new Set()
        for (const candidate of list) {
          if (typeof candidate !== 'string') continue
          const relative = candidate.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
          if (relative === '') continue
          const segments = relative.split('/')
          if (segments.some(segment => segment === '' || segment === '.' || segment === '..')) continue
          seen.add(relative)
          if (seen.size >= 5000) break
        }
        if (seen.size > 0) result.expandedByRoot[root] = Array.from(seen)
      }
      return result
    }

    function readPrefs() {
      try {
        if (typeof localStorage === 'undefined') return emptyPrefs()
        const raw = localStorage.getItem(STORAGE_KEY)
        if (raw === null || raw === '') return emptyPrefs()
        return sanitizePrefs(JSON.parse(raw))
      } catch (_error) {
        return emptyPrefs()
      }
    }

    function savePrefs(prefs) {
      try {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
      } catch (_error) {
        // Storage can be unavailable in private or restricted browsing contexts.
      }
    }

    function workspaceTarget(workspace, sessionId) {
      return {
        workspaceId: workspace.workspaceId,
        rootKey: normalizeRoot(workspace.path),
        title: typeof workspace.title === 'string' && workspace.title !== ''
          ? workspace.title
          : baseName(workspace.path),
        sessionId,
      }
    }

    function pickSession(workspace, sessionsSnapshot) {
      const ids = Array.isArray(workspace.sessionIds) ? workspace.sessionIds : []
      const byId = sessionsSnapshot && sessionsSnapshot.byId ? sessionsSnapshot.byId : {}
      const existing = ids.find(id => byId[id] !== undefined)
      return existing !== undefined ? existing : ids[0]
    }

    function resolveSelection(currentSessionId, workspaceSnapshot, sessionsSnapshot, lastRoot) {
      const items = workspaceSnapshot && Array.isArray(workspaceSnapshot.items)
        ? workspaceSnapshot.items
        : []
      const byId = sessionsSnapshot && sessionsSnapshot.byId ? sessionsSnapshot.byId : {}

      if (typeof currentSessionId === 'string' && currentSessionId !== '') {
        const member = items.find(item =>
          Array.isArray(item.sessionIds) && item.sessionIds.includes(currentSessionId))
        if (member !== undefined) {
          return workspaceTarget(member, currentSessionId)
        }

        const cwd = byId[currentSessionId] && byId[currentSessionId].cwd
        if (typeof cwd === 'string' && cwd !== '') {
          const cwdRoot = normalizeRoot(cwd)
          const matchingWorkspace = items.find(item => rootsEqual(item.path, cwdRoot))
          if (matchingWorkspace !== undefined) {
            return workspaceTarget(matchingWorkspace, currentSessionId)
          }
          return {
            workspaceId: null,
            rootKey: cwdRoot,
            title: baseName(cwdRoot) || cwdRoot,
            sessionId: currentSessionId,
          }
        }
      }

      if (typeof lastRoot === 'string' && lastRoot !== '') {
        const savedWorkspace = items.find(item => rootsEqual(item.path, lastRoot))
        if (savedWorkspace !== undefined) {
          const target = workspaceTarget(savedWorkspace, pickSession(savedWorkspace, sessionsSnapshot))
          target.rootKey = normalizeRoot(savedWorkspace.path)
          return target
        }
      }

      const withSession = items.find(item =>
        Array.isArray(item.sessionIds) && item.sessionIds.some(id => byId[id] !== undefined))
      if (withSession !== undefined) {
        return workspaceTarget(withSession, pickSession(withSession, sessionsSnapshot))
      }
      if (items.length > 0) {
        return workspaceTarget(items[0], pickSession(items[0], sessionsSnapshot))
      }
      return null
    }

    function compareEntries(left, right) {
      const leftDirectory = left.type === 'directory'
      const rightDirectory = right.type === 'directory'
      if (leftDirectory !== rightDirectory) return leftDirectory ? -1 : 1
      return collator.compare(left.name, right.name)
    }

    function sortEntries(entries) {
      return entries.slice().sort(compareEntries)
    }

    function failureText(t, failure) {
      if (failure !== null && typeof failure === 'object') {
        if (failure.code === 'workspace-file/not-found') return t('errorNotFound')
        if (failure.code === 'workspace-file/outside-workspace') return t('errorOutside')
        if (failure.code === 'workspace-file/not-directory') return t('errorNotDirectory')
        if (typeof failure.message === 'string' && failure.message !== '') {
          return t('errorGeneric') + ' ' + failure.message
        }
      }
      if (typeof failure === 'string' && failure !== '') {
        return t('errorGeneric') + ' ' + failure
      }
      return t('errorGeneric')
    }

    function errorMessage(error) {
      if (error !== null && typeof error === 'object' && typeof error.message === 'string') {
        return error.message
      }
      return typeof error === 'string' ? error : ''
    }

    function encodeAddressSegment(segment) {
      return encodeURIComponent(segment).replace(/%3A/gi, ':')
    }

    function sessionFileAddress(sessionId, absolutePath) {
      const normalized = absolutePath.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
      const encodedPath = normalized.split('/').map(encodeAddressSegment).join('/')
      return 'dsh-resource://file/session/'
        + encodeAddressSegment(sessionId) + '/' + encodedPath
    }

    function waitUntil(predicate, timeoutMs) {
      return new Promise(resolve => {
        let settled = false
        let timer = null
        const finish = value => {
          if (settled) return
          settled = true
          if (timer !== null) clearInterval(timer)
          resolve(value)
        }
        const started = Date.now()
        const check = () => {
          let value = false
          try {
            value = predicate() === true
          } catch (_error) {
            value = false
          }
          if (value) {
            finish(true)
            return true
          }
          if (Date.now() - started >= timeoutMs) {
            finish(false)
            return true
          }
          return false
        }
        if (check()) return
        timer = setInterval(check, 16)
      })
    }

    function useObservable(source) {
      const subscribe = useCallback(onChange => source.subscribe(onChange), [source])
      const getSnapshot = useCallback(() => source.getSnapshot(), [source])
      return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
    }

    function FolderTreeGlyph({ size, className }) {
      return h('svg', {
        xmlns: 'http://www.w3.org/2000/svg',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        className,
        style: { display: 'block' },
        'aria-hidden': true,
        focusable: 'false',
      },
      h('path', {
        d: 'M3.5 6.3A2.3 2.3 0 0 1 5.8 4h3.8l2.2 2.3h6.4a2.3 2.3 0 0 1 2.3 2.3v9.1a2.3 2.3 0 0 1-2.3 2.3H5.8a2.3 2.3 0 0 1-2.3-2.3V6.3Z',
        fill: 'currentColor',
        fillOpacity: 0.1,
        stroke: 'currentColor',
        strokeWidth: 1.55,
        strokeLinejoin: 'round',
      }),
      h('path', {
        d: 'M9.4 10.1v6.2M9.4 11.4h3.4M9.4 14.6h3.4',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }),
      h('circle', { cx: 9.4, cy: 10.1, r: 1.25, fill: 'currentColor' }),
      h('circle', { cx: 13.45, cy: 11.4, r: 1.25, fill: 'currentColor' }),
      h('circle', { cx: 13.45, cy: 14.6, r: 1.25, fill: 'currentColor' }))
    }

    function SidebarPanelIcon({ size }) {
      return h(FolderTreeGlyph, { size, className: 'dsh-wfi-panel-icon' })
    }

    function ChevronGlyph() {
      return h('svg', {
        width: 14,
        height: 14,
        viewBox: '0 0 20 20',
        fill: 'none',
        'aria-hidden': true,
        focusable: 'false',
      }, h('path', {
        d: 'M7.4 5.4 12.1 10l-4.7 4.6',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }))
    }

    function FolderGlyph() {
      return h('svg', {
        width: 18,
        height: 18,
        viewBox: '0 0 20 20',
        fill: 'none',
        'aria-hidden': true,
        focusable: 'false',
      },
      h('path', {
        d: 'M2.6 5.8A1.6 1.6 0 0 1 4.2 4.2h4.2l1.8 1.9h5.6a1.6 1.6 0 0 1 1.6 1.6v7.1a1.6 1.6 0 0 1-1.6 1.6H4.2a1.6 1.6 0 0 1-1.6-1.6V5.8Z',
        fill: 'currentColor',
        fillOpacity: 0.13,
        stroke: 'currentColor',
        strokeWidth: 1.45,
        strokeLinejoin: 'round',
      }))
    }

    function FileGlyph() {
      return h('svg', {
        width: 18,
        height: 18,
        viewBox: '0 0 20 20',
        fill: 'none',
        'aria-hidden': true,
        focusable: 'false',
      },
      h('path', {
        d: 'M5.1 2.8h5.5l4.2 4.2v9a1.6 1.6 0 0 1-1.6 1.6H5.1a1.6 1.6 0 0 1-1.6-1.6V4.4a1.6 1.6 0 0 1 1.6-1.6Z',
        stroke: 'currentColor',
        strokeWidth: 1.45,
        strokeLinejoin: 'round',
      }),
      h('path', {
        d: 'M10.4 2.9v4.3h4.2',
        stroke: 'currentColor',
        strokeWidth: 1.45,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }))
    }

    function collectVisiblePaths(root, levels, expanded) {
      const paths = []
      const visit = path => {
        const level = levels[path]
        if (level === undefined || level.status !== 'ready') return
        for (const entry of sortEntries(level.entries)) {
          const entryPath = rootKeyOf(path, entry.name)
          paths.push(entryPath)
          if (entry.type === 'directory' && expanded.has(entryPath)) visit(entryPath)
        }
      }
      visit(root)
      return paths
    }

    const CSS = `
      .dsh-wfi-page,
      .dsh-wfi-page * {
        box-sizing: border-box;
      }
      .dsh-wfi-page {
        flex: 1 1 auto;
        height: 100%;
        min-height: 0;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        background: var(--dsw-alias-bg-base);
        color: var(--dsw-alias-label-primary);
        font-family: inherit;
      }
      html[data-platform="darwin"] .dsh-wfi-page {
        padding-top: var(--dsh-frame-top-clearance, 0px);
      }
      .dsh-wfi-header {
        flex: none;
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 72px;
        padding: 16px 24px 14px;
        border-bottom: 1px solid var(--dsw-alias-border-l1);
      }
      .dsh-wfi-glyph {
        width: 36px;
        height: 36px;
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 10px;
        color: var(--dsw-alias-brand-primary);
        background: var(--dsw-alias-bg-layer-2);
      }
      .dsh-wfi-heading {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .dsh-wfi-title {
        margin: 0;
        font-size: 18px;
        line-height: 26px;
        font-weight: 600;
        letter-spacing: -0.01em;
      }
      .dsh-wfi-subtitle {
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 6px;
        color: var(--dsw-alias-label-secondary);
        font-size: 12px;
        line-height: 18px;
      }
      .dsh-wfi-workspace-name {
        flex: none;
        max-width: 45%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-weight: 500;
      }
      .dsh-wfi-dot {
        flex: none;
        color: var(--dsw-alias-border-l2);
      }
      .dsh-wfi-path {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .dsh-wfi-badge {
        flex: none;
        padding: 3px 9px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-label-secondary);
        font-size: 11px;
        line-height: 16px;
        font-weight: 500;
        white-space: nowrap;
      }
      .dsh-wfi-open-failure {
        flex: none;
        margin: 12px 24px 0;
        padding: 9px 12px;
        border: 1px solid var(--dsw-alias-state-error-primary);
        border-radius: 8px;
        background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-state-error-primary);
        font-size: 12px;
        line-height: 18px;
      }
      .dsh-wfi-body {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
      }
      .dsh-wfi-tree-wrap {
        flex: 1;
        min-height: 0;
        overflow: auto;
        padding: 8px 12px 12px;
        scrollbar-width: thin;
        scrollbar-color: var(--dsw-alias-border-l2) transparent;
      }
      .dsh-wfi-tree {
        width: max-content;
        min-width: 100%;
        outline: none;
        font-size: 13px;
        line-height: 20px;
      }
      .dsh-wfi-treeitem {
        display: flex;
        align-items: center;
        gap: 6px;
        width: 100%;
        min-height: 28px;
        padding-block: 3px;
        padding-inline-end: 10px;
        border-radius: 6px;
        color: var(--dsw-alias-label-primary);
        cursor: pointer;
        user-select: none;
        white-space: nowrap;
        outline: none;
      }
      .dsh-wfi-treeitem:hover {
        background: var(--dsw-alias-bg-layer-1);
      }
      .dsh-wfi-treeitem:focus-visible {
        background: var(--dsw-alias-bg-layer-1);
        box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary);
      }
      .dsh-wfi-treeitem[aria-disabled="true"] {
        color: var(--dsw-alias-label-secondary);
        cursor: default;
        opacity: 0.72;
      }
      .dsh-wfi-treeitem[aria-disabled="true"]:hover {
        background: transparent;
      }
      .dsh-wfi-chevron,
      .dsh-wfi-chevron-spacer {
        width: 14px;
        height: 14px;
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .dsh-wfi-chevron {
        color: var(--dsw-alias-label-secondary);
        transition: transform 100ms ease;
      }
      .dsh-wfi-chevron.is-open {
        transform: rotate(90deg);
      }
      .dsh-wfi-row-icon {
        width: 18px;
        height: 18px;
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--dsw-alias-label-secondary);
      }
      .dsh-wfi-name {
        min-width: 0;
        white-space: nowrap;
      }
      .dsh-wfi-note {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        min-height: 28px;
        padding-block: 4px;
        padding-inline-end: 10px;
        color: var(--dsw-alias-label-secondary);
        font-size: 12px;
        line-height: 18px;
      }
      .dsh-wfi-note-error {
        color: var(--dsw-alias-state-error-primary);
      }
      .dsh-wfi-retry {
        appearance: none;
        padding: 2px 9px;
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 6px;
        background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-label-primary);
        font: inherit;
        line-height: 16px;
        cursor: pointer;
      }
      .dsh-wfi-retry:hover {
        background: var(--dsw-alias-bg-layer-2);
      }
      .dsh-wfi-retry:focus-visible {
        outline: 2px solid var(--dsw-alias-brand-primary);
        outline-offset: 1px;
      }
      .dsh-wfi-spinner {
        width: 12px;
        height: 12px;
        flex: none;
        border: 1.5px solid var(--dsw-alias-border-l2);
        border-top-color: var(--dsw-alias-brand-primary);
        border-radius: 50%;
        animation: dsh-wfi-spin 800ms linear infinite;
      }
      .dsh-wfi-row-spinner {
        margin-inline-start: auto;
      }
      .dsh-wfi-empty {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 12px;
        padding: 32px;
        text-align: center;
        color: var(--dsw-alias-label-secondary);
        font-size: 13px;
        line-height: 20px;
      }
      .dsh-wfi-empty-glyph {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--dsw-alias-border-l2);
      }
      .dsh-wfi-footer {
        flex: none;
        padding: 10px 24px 14px;
        border-top: 1px solid var(--dsw-alias-border-l1);
        color: var(--dsw-alias-label-secondary);
        font-size: 12px;
        line-height: 18px;
      }
      .dsh-wfi-panel-icon {
        display: block;
      }
      @keyframes dsh-wfi-spin {
        to { transform: rotate(360deg); }
      }
      @media (prefers-reduced-motion: reduce) {
        .dsh-wfi-chevron {
          transition: none;
        }
        .dsh-wfi-spinner {
          animation-duration: 1600ms;
        }
      }
    `

    const SIDEBAR_CSS = `
      .dsh-wfi-host {
        grid-column: 2;
        grid-row: 5;
        min-width: 0;
        padding-bottom: 8px;
        color: var(--dsw-alias-label-primary);
      }
      .dsh-wfi-host *,
      .dsh-wfi-host *::before,
      .dsh-wfi-host *::after {
        box-sizing: border-box;
      }
      .dsh-wfi-inline {
        display: flex;
        flex-direction: column;
        min-width: 0;
        margin-top: 4px;
        padding-top: 4px;
        border-top: 1px solid var(--dsw-alias-border-l1);
      }
      .dsh-wfi-inline-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        min-height: 28px;
        padding: 0 8px 0 var(--dsh-sidebar-row-padding);
        color: var(--dsw-alias-label-tertiary);
        font-size: 12px;
        line-height: 18px;
        font-weight: 500;
      }
      .dsh-wfi-inline-title {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .dsh-wfi-inline-badge {
        flex: none;
        padding: 1px 5px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 5px;
        color: var(--dsw-alias-label-tertiary);
        font-size: 10px;
        line-height: 14px;
        font-weight: 400;
      }
      .dsh-wfi-host .dsh-wfi-tree-wrap {
        flex: none;
        min-height: 0;
        overflow: visible;
        padding: 0 4px;
        scrollbar-width: auto;
      }
      .dsh-wfi-host .dsh-wfi-tree {
        width: 100%;
        min-width: 0;
        font-size: 13px;
        line-height: 18px;
      }
      .dsh-wfi-host .dsh-wfi-treeitem {
        gap: 4px;
        min-height: 24px;
        padding-block: 2px;
        padding-inline-end: 6px;
        border-radius: 4px;
        font-size: 13px;
        line-height: 18px;
      }
      .dsh-wfi-host .dsh-wfi-treeitem:hover {
        background: var(--dsw-alias-interactive-bg-hover);
      }
      .dsh-wfi-host .dsh-wfi-treeitem:focus-visible {
        background: var(--dsw-alias-interactive-bg-hover);
        box-shadow: inset 0 0 0 1px var(--dsw-alias-state-business-primary);
      }
      .dsh-wfi-host .dsh-wfi-name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .dsh-wfi-host .dsh-wfi-chevron,
      .dsh-wfi-host .dsh-wfi-chevron-spacer {
        width: 12px;
        height: 16px;
      }
      .dsh-wfi-host .dsh-wfi-row-icon {
        width: 16px;
        height: 16px;
      }
      .dsh-wfi-host .dsh-wfi-row-icon svg {
        width: 16px;
        height: 16px;
      }
      .dsh-wfi-host .dsh-wfi-note {
        padding-block: 3px;
        padding-inline-end: 6px;
        font-size: 12px;
        line-height: 17px;
      }
      .dsh-wfi-host .dsh-wfi-empty {
        flex: none;
        align-items: flex-start;
        justify-content: flex-start;
        gap: 4px;
        padding: 4px var(--dsh-sidebar-row-padding) 8px;
        text-align: left;
        font-size: 12px;
        line-height: 18px;
      }
      .dsh-wfi-host .dsh-wfi-empty-glyph {
        display: none;
      }
      .dsh-wfi-host .dsh-wfi-open-failure {
        margin: 4px 8px;
        padding: 6px 8px;
        border-radius: 6px;
        font-size: 11px;
        line-height: 16px;
      }
      .dsh-wfi-inline-hint {
        padding: 2px var(--dsh-sidebar-row-padding) 0;
        color: var(--dsw-alias-label-tertiary);
        font-size: 11px;
        line-height: 16px;
        overflow-wrap: anywhere;
      }
    `

    function WorkspaceFileIndexPage({ ctx, t }) {
      const current = useObservable(ctx.uiSession.adapter.current)
      const workspaceSnapshot = useObservable(ctx.workspaces.list)
      const sessionsSnapshot = useObservable(ctx.sessions.list)
      const [prefs, setPrefs] = useState(readPrefs)
      const [levels, setLevels] = useState({})
      const [tabStop, setTabStop] = useState(null)
      const [openingPath, setOpeningPath] = useState(null)
      const [openFailure, setOpenFailure] = useState(null)
      const treeRef = useRef(null)
      const openingRef = useRef(null)
      const generationRef = useRef(0)
      const controllersRef = useRef(new Set())

      const currentSessionId = current && typeof current.key === 'string' ? current.key : undefined
      const target = useMemo(
        () => resolveSelection(currentSessionId, workspaceSnapshot, sessionsSnapshot, prefs.lastRoot),
        [currentSessionId, workspaceSnapshot, sessionsSnapshot, prefs.lastRoot],
      )
      const rootKey = target && target.rootKey ? target.rootKey : ''
      const sessionId = target && target.sessionId ? target.sessionId : undefined
      const expandedRels = rootKey !== '' && Array.isArray(prefs.expandedByRoot[rootKey])
        ? prefs.expandedByRoot[rootKey]
        : EMPTY_STRING_LIST

      useEffect(() => {
        savePrefs(prefs)
      }, [prefs])

      useEffect(() => {
        if (rootKey === '' || prefs.lastRoot === rootKey) return
        setPrefs(prev => prev.lastRoot === rootKey ? prev : { ...prev, lastRoot: rootKey })
      }, [rootKey, prefs.lastRoot])

      const expandedSet = useMemo(() => {
        const next = new Set()
        if (rootKey === '') return next
        next.add(rootKey)
        for (const relative of expandedRels) next.add(rootKeyOf(rootKey, relative))
        return next
      }, [expandedRels, rootKey])

      const abortAll = useCallback(() => {
        for (const controller of controllersRef.current) controller.abort()
        controllersRef.current.clear()
      }, [])

      const loadDirectory = useCallback(async path => {
        if (sessionId === undefined || rootKey === '') return
        const generation = generationRef.current
        const controller = new AbortController()
        controllersRef.current.add(controller)
        setLevels(prev => ({ ...prev, [path]: { status: 'loading' } }))
        try {
          const result = await ctx.remote.workspaceFiles.list(sessionId, path, controller.signal)
          if (controller.signal.aborted || generationRef.current !== generation) return
          if (result && result.ok === true) {
            const value = result.value && typeof result.value === 'object' ? result.value : {}
            const entries = Array.isArray(value.entries) ? value.entries : []
            setLevels(prev => ({
              ...prev,
              [path]: {
                status: 'ready',
                entries,
                truncated: value.truncated === true,
              },
            }))
          } else {
            setLevels(prev => ({
              ...prev,
              [path]: {
                status: 'error',
                failure: result && result.error ? result.error : null,
              },
            }))
          }
        } catch (error) {
          if (controller.signal.aborted || generationRef.current !== generation) return
          setLevels(prev => ({
            ...prev,
            [path]: {
              status: 'error',
              failure: { message: errorMessage(error) },
            },
          }))
        } finally {
          controllersRef.current.delete(controller)
        }
      }, [ctx, sessionId, rootKey])

      useEffect(() => {
        generationRef.current += 1
        abortAll()
        setLevels({})
        setTabStop(null)
        setOpenFailure(null)
        if (sessionId === undefined || rootKey === '') return undefined
        void loadDirectory(rootKey)
        return () => {
          generationRef.current += 1
          abortAll()
        }
      }, [sessionId, rootKey, loadDirectory, abortAll])

      useEffect(() => {
        if (sessionId === undefined || rootKey === '') return
        for (const path of expandedSet) {
          if (path === rootKey || levels[path] !== undefined) continue
          const parent = parentPathOf(path, rootKey)
          if (parent === null || !expandedSet.has(parent)) continue
          const parentLevel = levels[parent]
          if (parentLevel === undefined || parentLevel.status !== 'ready') continue
          const exists = parentLevel.entries.some(entry =>
            entry.type === 'directory' && rootKeyOf(parent, entry.name) === path)
          if (exists) void loadDirectory(path)
        }
      }, [expandedSet, levels, loadDirectory, rootKey, sessionId])

      const visiblePaths = useMemo(
        () => rootKey === '' ? [] : collectVisiblePaths(rootKey, levels, expandedSet),
        [rootKey, levels, expandedSet],
      )
      const activeTabStop = tabStop !== null && visiblePaths.includes(tabStop)
        ? tabStop
        : (visiblePaths.length > 0 ? visiblePaths[0] : null)

      function toggleDirectory(path) {
        if (rootKey === '') return
        const relative = relativePathOf(rootKey, path)
        if (relative === null || relative === '') return
        const wasExpanded = expandedSet.has(path)
        setPrefs(prev => {
          const list = new Set(Array.isArray(prev.expandedByRoot[rootKey])
            ? prev.expandedByRoot[rootKey]
            : EMPTY_STRING_LIST)
          if (list.has(relative)) list.delete(relative)
          else list.add(relative)
          return {
            ...prev,
            expandedByRoot: {
              ...prev.expandedByRoot,
              [rootKey]: Array.from(list).sort((left, right) => left.localeCompare(right)),
            },
          }
        })
        if (!wasExpanded) {
          setLevels(prev => {
            if (prev[path] === undefined || prev[path].status !== 'error') return prev
            const next = { ...prev }
            delete next[path]
            return next
          })
        }
        setTabStop(path)
      }

      async function openFile(path) {
        if (target === null || sessionId === undefined || rootKey === '') return
        if (openingRef.current !== null) return
        openingRef.current = path
        setOpeningPath(path)
        setOpenFailure(null)
        try {
          const address = sessionFileAddress(sessionId, path)
          ctx.uiWorkspace.openSession(sessionId)
          if (ctx.sidebarRight.mounted.getSnapshot() !== sessionId) {
            const ready = await waitUntil(
              () => ctx.sidebarRight.mounted.getSnapshot() === sessionId,
              2000,
            )
            if (!ready || ctx.sidebarRight.mounted.getSnapshot() !== sessionId) {
              throw new Error(t('openTimeout'))
            }
          }
          ctx.sidebarRight.openResource(address)
        } catch (error) {
          const detail = errorMessage(error)
          setOpenFailure(t('openFailed') + (detail === '' ? '' : ' ' + detail))
        } finally {
          openingRef.current = null
          setOpeningPath(null)
        }
      }

      async function closeFile(path) {
        if (target === null || sessionId === undefined || rootKey === '') return
        if (openingRef.current === path) {
          await waitUntil(() => openingRef.current !== path, 2000)
        }
        if (ctx.sidebarRight.mounted.getSnapshot() !== sessionId) return
        try {
          const address = sessionFileAddress(sessionId, path)
          const tabs = ctx.sidebarRight.openTabs.getSnapshot()
            .filter(tab => tab.sessionId === sessionId && tab.contentId === address)
          for (const tab of tabs) ctx.sidebarRight.close(tab.tabId)
          setOpenFailure(null)
        } catch (error) {
          const detail = errorMessage(error)
          setOpenFailure(t('closeFailed') + (detail === '' ? '' : ' ' + detail))
        }
      }

      function handleTreeKeyDown(event) {
        const tree = treeRef.current
        if (tree === null) return
        const eventTarget = event.target
        if (eventTarget === null || typeof eventTarget.closest !== 'function') return
        const item = eventTarget.closest('[role="treeitem"]')
        if (item === null || !tree.contains(item)) return
        const items = Array.from(tree.querySelectorAll('[role="treeitem"]'))
        const index = items.indexOf(item)
        if (index < 0) return
        const path = item.dataset.wfiPath
        const kind = item.dataset.wfiKind
        const parent = item.dataset.wfiParent

        if (event.key === 'ArrowDown') {
          if (index + 1 < items.length) {
            event.preventDefault()
            items[index + 1].focus()
          }
          return
        }
        if (event.key === 'ArrowUp') {
          if (index > 0) {
            event.preventDefault()
            items[index - 1].focus()
          }
          return
        }
        if (event.key === 'Home') {
          event.preventDefault()
          if (items.length > 0) items[0].focus()
          return
        }
        if (event.key === 'End') {
          event.preventDefault()
          if (items.length > 0) items[items.length - 1].focus()
          return
        }
        if (event.key === 'ArrowRight') {
          if (kind !== 'directory') return
          event.preventDefault()
          if (item.getAttribute('aria-expanded') === 'true') {
            const child = items.find(candidate => candidate.dataset.wfiParent === path)
            if (child !== undefined) child.focus()
          } else {
            toggleDirectory(path)
          }
          return
        }
        if (event.key === 'ArrowLeft') {
          if (kind === 'directory' && item.getAttribute('aria-expanded') === 'true') {
            event.preventDefault()
            toggleDirectory(path)
            return
          }
          if (parent !== undefined && parent !== rootKey) {
            const parentItem = items.find(candidate => candidate.dataset.wfiPath === parent)
            if (parentItem !== undefined) {
              event.preventDefault()
              parentItem.focus()
            }
          }
          return
        }
        if (event.key === 'Enter' || event.key === ' ') {
          if (item.getAttribute('aria-disabled') === 'true') return
          event.preventDefault()
          if (kind === 'directory') toggleDirectory(path)
          else if (kind === 'file') void openFile(path)
        }
      }

      function renderLevel(path, depth) {
        const level = levels[path]
        const noteStyle = { paddingInlineStart: `${4 + depth * 11}px` }
        if (level === undefined || level.status === 'loading') {
          return h('div', {
            key: path + ':loading',
            role: 'none',
            className: 'dsh-wfi-note',
            style: noteStyle,
          },
          h('span', { className: 'dsh-wfi-spinner', 'aria-hidden': true }),
          h('span', null, t('loading')))
        }
        if (level.status === 'error') {
          return h('div', {
            key: path + ':error',
            role: 'none',
            className: 'dsh-wfi-note dsh-wfi-note-error',
            style: noteStyle,
          },
          h('span', null, failureText(t, level.failure)),
          h('button', {
            type: 'button',
            className: 'dsh-wfi-retry',
            onClick: () => { void loadDirectory(path) },
          }, t('retry')))
        }
        if (level.entries.length === 0) {
          return h('div', {
            key: path + ':empty',
            role: 'none',
            className: 'dsh-wfi-note',
            style: noteStyle,
          }, h('span', null, t('emptyFolder')))
        }

        const rows = []
        for (const entry of sortEntries(level.entries)) {
          const entryPath = rootKeyOf(path, entry.name)
          const indentStyle = { paddingInlineStart: `${4 + depth * 11}px` }
          const baseProps = {
            role: 'treeitem',
            tabIndex: entryPath === activeTabStop ? 0 : -1,
            'aria-level': depth + 1,
            'data-wfi-row': 'true',
            'data-wfi-path': entryPath,
            'data-wfi-parent': path,
          }
          if (entry.type === 'directory') {
            const open = expandedSet.has(entryPath)
            rows.push(h('div', {
              key: entryPath,
              role: 'none',
              className: 'dsh-wfi-directory',
            },
            h('div', {
              ...baseProps,
              className: 'dsh-wfi-treeitem',
              'data-wfi-kind': 'directory',
              'aria-expanded': open,
              style: indentStyle,
              onClick: () => { toggleDirectory(entryPath) },
              onFocus: () => { setTabStop(entryPath) },
            },
            h('span', {
              className: 'dsh-wfi-chevron' + (open ? ' is-open' : ''),
              'aria-hidden': true,
            }, h(ChevronGlyph)),
            h('span', { className: 'dsh-wfi-row-icon', 'aria-hidden': true }, h(FolderGlyph)),
            h('span', { className: 'dsh-wfi-name' }, entry.name)),
            open ? h('div', { role: 'group', className: 'dsh-wfi-group' },
              renderLevel(entryPath, depth + 1)) : null))
          } else if (entry.type === 'file') {
            const opening = openingPath === entryPath
            rows.push(h('div', {
              ...baseProps,
              key: entryPath,
              className: 'dsh-wfi-treeitem dsh-wfi-file',
              'data-wfi-kind': 'file',
              'aria-busy': opening ? true : undefined,
              style: indentStyle,
              onClick: event => {
                if (event.detail <= 1) void openFile(entryPath)
              },
              onDoubleClick: event => {
                event.preventDefault()
                event.stopPropagation()
                void closeFile(entryPath)
              },
              onFocus: () => { setTabStop(entryPath) },
            },
            h('span', { className: 'dsh-wfi-chevron-spacer', 'aria-hidden': true }),
            h('span', { className: 'dsh-wfi-row-icon', 'aria-hidden': true }, h(FileGlyph)),
            h('span', { className: 'dsh-wfi-name' }, entry.name),
            opening ? h('span', { className: 'dsh-wfi-spinner dsh-wfi-row-spinner', 'aria-hidden': true }) : null))
          } else {
            rows.push(h('div', {
              ...baseProps,
              key: entryPath,
              className: 'dsh-wfi-treeitem dsh-wfi-other',
              'data-wfi-kind': 'other',
              'aria-disabled': 'true',
              title: t('other'),
              style: indentStyle,
              onFocus: () => { setTabStop(entryPath) },
            },
            h('span', { className: 'dsh-wfi-chevron-spacer', 'aria-hidden': true }),
            h('span', { className: 'dsh-wfi-row-icon', 'aria-hidden': true }, h(FileGlyph)),
            h('span', { className: 'dsh-wfi-name' }, entry.name)))
          }
        }
        if (level.truncated) {
          rows.push(h('div', {
            key: path + ':truncated',
            role: 'none',
            className: 'dsh-wfi-note',
            style: noteStyle,
          }, h('span', null, t('truncated'))))
        }
        return rows
      }

      let content
      if (target === null) {
        const loadingWorkspace = workspaceSnapshot && workspaceSnapshot.phase === 'pending'
        content = h('div', { className: 'dsh-wfi-empty', role: 'status' },
          h('span', { className: 'dsh-wfi-empty-glyph', 'aria-hidden': true },
            h(FolderTreeGlyph, { size: 44 })),
          h('span', null, loadingWorkspace ? t('loadingWorkspace') : t('noWorkspace')))
      } else if (sessionId === undefined) {
        content = h('div', { className: 'dsh-wfi-empty', role: 'status' },
          h('span', { className: 'dsh-wfi-empty-glyph', 'aria-hidden': true },
            h(FolderTreeGlyph, { size: 44 })),
          h('span', null, t('noSession')))
      } else {
        content = h('div', { className: 'dsh-wfi-tree-wrap' },
          h('div', {
            className: 'dsh-wfi-tree',
            role: 'tree',
            'aria-label': t('treeAria'),
            ref: treeRef,
            onKeyDown: handleTreeKeyDown,
          }, renderLevel(rootKey, 0)))
      }

      return h(React.Fragment, null,
        h('style', null, CSS, SIDEBAR_CSS),
        h('section', {
          className: 'dsh-wfi-inline',
          'aria-label': t('panel'),
          title: target === null ? t('panel') : target.title + ' · ' + target.rootKey,
          'data-dsh-sidebar-file-index': 'true',
        },
        h('div', { className: 'dsh-wfi-inline-head' },
          h('span', { className: 'dsh-wfi-inline-title' }, t('panel')),
          h('span', { className: 'dsh-wfi-inline-badge' }, t('readonly'))),
        openFailure !== null
          ? h('div', { className: 'dsh-wfi-open-failure', role: 'alert' }, openFailure)
          : null,
        content,
        h('div', { className: 'dsh-wfi-inline-hint' }, t('hint'))))
    }

    function SidebarFileTreeMount({ wide, ctx, t }) {
      const [host, setHost] = useState(null)
      useEffect(() => {
        if (wide !== true) {
          setHost(null)
          return undefined
        }
        const scroll = document.querySelector('[data-sidebar-scrollport]')
        if (scroll === null) {
          setHost(null)
          return undefined
        }
        const node = document.createElement('div')
        node.className = 'dsh-wfi-host'
        node.setAttribute('data-dsh-sidebar-file-index-host', '')
        scroll.appendChild(node)
        setHost(node)
        return () => {
          setHost(null)
          node.remove()
        }
      }, [wide])
      if (host === null) return null
      return ReactDOM.createPortal(h(WorkspaceFileIndexPage, { ctx, t }), host)
    }

    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { en: EN, zh: ZH }), 'workspace-file-index: dictionaries')
      ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
        name: 'sidebar.footer.action',
        id: PANEL_ID + ':mount',
        order: 100,
        locale: NS,
      }, props => h(SidebarFileTreeMount, {
        wide: props.wide === true,
        ctx,
        t: typeof props.t === 'function' ? props.t : t,
      }))), 'workspace-file-index: inline sidebar tree')
    }

    return {
      inject: [
        'slots',
        'locale',
        'sidebarRight',
        'uiWorkspace',
        'uiSession',
        'workspaces',
        'sessions',
        'remote',
        'remote.workspaceFiles',
      ],
      apply,
    }
  },
})

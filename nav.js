/* nav.js | Admin sidebar menu, built in ONE place for every admin page.
   To switch on a new section later, change its  ready  value to true below. Nothing else needs editing.
   Each admin page needs:  <body data-page="...">  and an empty  <div id="side-nav"></div>  in its sidebar. */
(function () {
  'use strict';

  const GROUPS = [
    { label: 'Main', items: [
      { key: 'dashboard',  label: 'Overview',        icon: 'layout-dashboard', href: 'dashboard.html',  ready: true },
      { key: 'students',   label: 'Students',        icon: 'users',            href: 'students.html',   ready: true  },
      { key: 'teachers',   label: 'Teachers',        icon: 'presentation',     href: 'teachers.html',   ready: true  },
      { key: 'classes',    label: 'Classes',         icon: 'school',           href: 'classes.html',    ready: true  },
      { key: 'admissions', label: 'Admissions',      icon: 'file-pen',         href: 'admissions.html', ready: true }
    ] },
    { label: 'Website', items: [
      { key: 'news',       label: 'News and events', icon: 'newspaper',        href: 'news.html',       ready: true  },
      { key: 'gallery',    label: 'Gallery',         icon: 'images',           href: 'gallery.html',    ready: true  },
      { key: 'messages',   label: 'Messages',        icon: 'mail',             href: 'messages.html',   ready: true  },
      { key: 'settings',   label: 'Settings',        icon: 'settings',         href: 'settings.html',   ready: true  }
    ] }
  ];

  const mount = document.getElementById('side-nav');
  if (!mount) return;
  const current = document.body.getAttribute('data-page');

  function icon(name) {
    const i = document.createElement('i');
    i.setAttribute('data-lucide', name);
    i.setAttribute('aria-hidden', 'true');
    return i;
  }

  GROUPS.forEach(function (group) {
    const wrap = document.createElement('div');
    const label = document.createElement('div');
    label.className = 'nav-label';
    label.textContent = group.label;
    const list = document.createElement('ul');
    list.className = 'side-nav';

    group.items.forEach(function (item) {
      const li = document.createElement('li');
      let node;
      if (item.ready) {
        node = document.createElement('a');
        node.href = item.href;
        node.className = 'nav-item' + (item.key === current ? ' active' : '');
        if (item.key === current) node.setAttribute('aria-current', 'page');
        node.append(icon(item.icon), document.createTextNode(item.label));
      } else {
        node = document.createElement('span');
        node.className = 'nav-item soon';
        node.setAttribute('aria-disabled', 'true');
        const tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = 'Soon';
        node.append(icon(item.icon), document.createTextNode(item.label), tag);
      }
      li.append(node);
      list.append(li);
    });

    wrap.append(label, list);
    mount.append(wrap);
  });

  if (window.lucide) window.lucide.createIcons();   // turn the <i data-lucide> placeholders into icons
})();

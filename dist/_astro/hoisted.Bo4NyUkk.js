function g(e){switch(e){case"car":return"/car-tours";case"motorcycle":return"/motorcycle-tours";case"hiking":return"/hiking";default:return"/car-tours"}}const m=document.getElementById("search-data-json");let b=[];if(m&&m.textContent)try{b=JSON.parse(m.textContent)}catch(e){console.error("Failed to parse search data",e)}const o=document.getElementById("mobile-menu-button"),c=document.getElementById("mobile-menu"),f=document.getElementById("menu-icon-open"),v=document.getElementById("menu-icon-close");function E(e){!o||!c||(o.setAttribute("aria-expanded",String(e)),c.setAttribute("aria-hidden",String(!e)),e?(c.classList.remove("hidden"),f?.classList.add("hidden"),v?.classList.remove("hidden")):(c.classList.add("hidden"),f?.classList.remove("hidden"),v?.classList.add("hidden")))}o&&c&&(o.setAttribute("aria-expanded","false"),c.setAttribute("aria-hidden","true"),o.addEventListener("click",()=>{const e=o.getAttribute("aria-expanded")==="true";E(!e)}));const l=document.getElementById("mobile-search-toggle"),u=document.getElementById("mobile-search-bar"),a=document.getElementById("mobile-search-input");function w(e){!l||!u||(l.setAttribute("aria-expanded",String(e)),u.setAttribute("aria-hidden",String(!e)),e?(u.classList.remove("hidden"),a?.focus()):u.classList.add("hidden"))}l&&u&&(l.setAttribute("aria-expanded","false"),u.setAttribute("aria-hidden","true"),l.addEventListener("click",()=>{const e=l.getAttribute("aria-expanded")==="true";w(!e)}));function h(e){const t=e.trim().toLowerCase();return t?b.filter(n=>n.title.toLowerCase().includes(t)||n.description.toLowerCase().includes(t)||n.highlights.toLowerCase().includes(t)||n.duration.toLowerCase().includes(t)||n.price.toLowerCase().includes(t)):[]}function y(e,t,n){if(!e.trim().toLowerCase()){n.classList.add("hidden"),t.innerHTML="";return}const p=h(e);p.length===0?t.innerHTML=`
        <div class="p-4 text-center text-sm text-gray-500">
          No adventures found matching "<span class="font-semibold text-gray-700">${e}</span>"
        </div>
      `:t.innerHTML=p.map(s=>`
          <a
            href="${g(s.type)}/${s.slug}"
            class="flex items-center space-x-3 p-3 hover:bg-orange-50 transition-colors duration-150 group"
          >

            <img
              src="${s.image}"
              alt="${s.title}"
              class="w-14 h-14 object-cover rounded-xl flex-shrink-0 group-hover:scale-105 transition-transform"
            />
            <div class="flex-1 min-w-0">
              <h4 class="text-sm font-bold text-gray-900 group-hover:text-orange-600 truncate">${s.title}</h4>
              <p class="text-xs text-gray-500 truncate mt-0.5">${s.description}</p>
              <div class="flex items-center space-x-3 mt-1 text-xs">
                <span class="text-orange-600 font-semibold">${s.duration}</span>
                <span class="text-gray-300">•</span>
                <span class="text-gray-900 font-bold">${s.price} <span class="text-[10px] font-normal text-gray-500">(Double Sharing)</span></span>
              </div>
            </div>
          </a>
        `).join(""),n.classList.remove("hidden")}const d=document.getElementById("desktop-search-input"),L=document.getElementById("desktop-search-results"),i=document.getElementById("desktop-search-dropdown");d&&L&&i&&(d.addEventListener("input",e=>{y(e.target.value,L,i)}),d.addEventListener("focus",e=>{e.target.value.trim()&&i.classList.remove("hidden")}),d.addEventListener("keydown",e=>{if(e.key==="Enter"){const t=h(d.value);t.length>0&&(e.preventDefault(),window.location.href=`${g(t[0].type)}/${t[0].slug}`)}}));const x=document.getElementById("mobile-search-results"),r=document.getElementById("mobile-search-dropdown");a&&x&&r&&(a.addEventListener("input",e=>{y(e.target.value,x,r)}),a.addEventListener("focus",e=>{e.target.value.trim()&&r.classList.remove("hidden")}),a.addEventListener("keydown",e=>{if(e.key==="Enter"){const t=h(a.value);t.length>0&&(e.preventDefault(),window.location.href=`${g(t[0].type)}/${t[0].slug}`)}}));document.addEventListener("click",e=>{const t=e.target;i&&!d?.contains(t)&&!i.contains(t)&&i.classList.add("hidden"),r&&!a?.contains(t)&&!r.contains(t)&&r.classList.add("hidden")});document.addEventListener("keydown",e=>{e.key==="Escape"&&(i?.classList.add("hidden"),r?.classList.add("hidden"))});

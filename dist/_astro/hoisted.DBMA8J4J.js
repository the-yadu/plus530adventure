function y(e){switch(e){case"car":return"/car-tours";case"motorcycle":return"/motorcycle-tours";case"hiking":return"/hiking";default:return"/car-tours"}}const m=document.getElementById("search-data-json");let L=[];if(m&&m.textContent)try{L=JSON.parse(m.textContent)}catch(e){console.error("Failed to parse search data",e)}const r=document.getElementById("mobile-menu-button"),d=document.getElementById("mobile-menu"),p=document.getElementById("menu-icon-open"),f=document.getElementById("menu-icon-close");function E(e){!r||!d||(r.setAttribute("aria-expanded",String(e)),d.setAttribute("aria-hidden",String(!e)),e?(d.classList.remove("hidden"),p?.classList.add("hidden"),f?.classList.remove("hidden")):(d.classList.add("hidden"),p?.classList.remove("hidden"),f?.classList.add("hidden")))}r&&d&&(r.setAttribute("aria-expanded","false"),d.setAttribute("aria-hidden","true"),r.addEventListener("click",()=>{const e=r.getAttribute("aria-expanded")==="true";E(!e)}));const o=document.getElementById("mobile-search-toggle"),c=document.getElementById("mobile-search-bar"),l=document.getElementById("mobile-search-input");function B(e){!o||!c||(o.setAttribute("aria-expanded",String(e)),c.setAttribute("aria-hidden",String(!e)),e?(c.classList.remove("hidden"),l?.focus()):c.classList.add("hidden"))}o&&c&&(o.setAttribute("aria-expanded","false"),c.setAttribute("aria-hidden","true"),o.addEventListener("click",()=>{const e=o.getAttribute("aria-expanded")==="true";B(!e)}));function v(e,n,g){const i=e.trim().toLowerCase();if(!i){g.classList.add("hidden"),n.innerHTML="";return}const h=L.filter(t=>t.title.toLowerCase().includes(i)||t.description.toLowerCase().includes(i)||t.highlights.toLowerCase().includes(i)||t.duration.toLowerCase().includes(i)||t.price.toLowerCase().includes(i));h.length===0?n.innerHTML=`
        <div class="p-4 text-center text-sm text-gray-500">
          No adventures found matching "<span class="font-semibold text-gray-700">${e}</span>"
        </div>
      `:n.innerHTML=h.map(t=>`
          <a
            href="${y(t.type)}/${t.slug}"
            class="flex items-center space-x-3 p-3 hover:bg-orange-50 transition-colors duration-150 group"
          >

            <img
              src="${t.image}"
              alt="${t.title}"
              class="w-14 h-14 object-cover rounded-xl flex-shrink-0 group-hover:scale-105 transition-transform"
            />
            <div class="flex-1 min-w-0">
              <h4 class="text-sm font-bold text-gray-900 group-hover:text-orange-600 truncate">${t.title}</h4>
              <p class="text-xs text-gray-500 truncate mt-0.5">${t.description}</p>
              <div class="flex items-center space-x-3 mt-1 text-xs">
                <span class="text-orange-600 font-semibold">${t.duration}</span>
                <span class="text-gray-300">•</span>
                <span class="text-gray-900 font-bold">${t.price} <span class="text-[10px] font-normal text-gray-500">(Double Sharing)</span></span>
              </div>
            </div>
          </a>
        `).join(""),g.classList.remove("hidden")}const u=document.getElementById("desktop-search-input"),x=document.getElementById("desktop-search-results"),s=document.getElementById("desktop-search-dropdown");u&&x&&s&&(u.addEventListener("input",e=>{v(e.target.value,x,s)}),u.addEventListener("focus",e=>{e.target.value.trim()&&s.classList.remove("hidden")}));const b=document.getElementById("mobile-search-results"),a=document.getElementById("mobile-search-dropdown");l&&b&&a&&(l.addEventListener("input",e=>{v(e.target.value,b,a)}),l.addEventListener("focus",e=>{e.target.value.trim()&&a.classList.remove("hidden")}));document.addEventListener("click",e=>{const n=e.target;s&&!u?.contains(n)&&!s.contains(n)&&s.classList.add("hidden"),a&&!l?.contains(n)&&!a.contains(n)&&a.classList.add("hidden")});document.addEventListener("keydown",e=>{e.key==="Escape"&&(s?.classList.add("hidden"),a?.classList.add("hidden"))});

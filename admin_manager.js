/* Owner-only shared catalog, chapter, and page manager. Loaded after app.js. */
(function(){
  const $ = id => document.getElementById(id);
  let managedComic = null;
  let managedChapter = null;
  let chapterRows = [];
  let pageRows = [];
  const slugify = value => String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,70) || `chapter-${Date.now()}`;
  const safe = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fileType = file => ({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/avif':'avif','image/gif':'gif'}[file.type]);
  async function uploadFile(file, folder){
    if(!fileType(file)) throw new Error(`Unsupported image format: ${file.name}`);
    const result = await apiRequest(`/api/admin/upload?folder=${encodeURIComponent(folder)}`,{method:'POST',headers:{'Content-Type':file.type},body:file});
    return result.key;
  }
  function requireAdmin(){if(!authSession)throw new Error('Please sign in with the authorized administrator account.');}
  function addComicCreateUI(){
    const panel=$('sharedComicCreate');
    panel.innerHTML=`<div class="manager-toolbar"><div><p class="eyebrow">NEW SERIES</p><h2>Add a comic series</h2><p class="manager-hint">Create the series here, then add chapters and upload their pages below.</p></div></div>
      <form id="sharedCreateComicForm" class="manager-form">
        <label>Comic title<input id="sharedNewComicTitle" required maxlength="120" placeholder="Comic title"></label>
        <label>URL slug<input id="sharedNewComicSlug" required maxlength="90" placeholder="comic-title"></label>
        <label class="wide">Description<textarea id="sharedNewComicDescription" rows="2" maxlength="1000"></textarea></label>
        <label>Square thumbnail<input id="sharedNewComicCover" type="file" accept="image/jpeg,image/png,image/webp,image/avif"></label>
        <label>Initial status<select id="sharedNewComicStatus"><option value="draft">Draft (not public)</option><option value="published">Published</option></select></label>
        <div class="wide"><button class="solid-button" type="submit">Create comic series</button></div>
      </form>`;
    panel.hidden=false;
    $('sharedNewComicTitle').addEventListener('input',()=>{if(!$('sharedNewComicSlug').dataset.touched)$('sharedNewComicSlug').value=slugify($('sharedNewComicTitle').value);});
    $('sharedNewComicSlug').addEventListener('input',()=>{$('sharedNewComicSlug').dataset.touched='1';});
    $('sharedCreateComicForm').addEventListener('submit',async e=>{
      e.preventDefault();try{requireAdmin();const title=$('sharedNewComicTitle').value.trim();const slug=slugify($('sharedNewComicSlug').value);const rows=await apiRequest('/api/admin/comics',{method:'POST',body:JSON.stringify({title,slug,description:$('sharedNewComicDescription').value.trim(),status:$('sharedNewComicStatus').value,sort_order:(library.reduce((max,c)=>Math.max(max,Number(c.sort_order??c.raw?.sort_order)||0),-10)+10)})});const row=Array.isArray(rows)?rows[0]:rows;const id=row?.id;if(!id)throw new Error('Comic was created but the API did not return its ID.');const cover=$('sharedNewComicCover').files[0];if(cover){const key=await uploadFile(cover,`comics/${id}`);await apiRequest(`/api/admin/comics/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({thumbnail_key:key})});}alert('Comic series created. Add its chapters next.');await renderAdmin();const created=library.find(c=>String(c.dbId)===String(id));if(created)await openChapterManager(created);
      }catch(err){alert(`Could not create comic: ${err.message}`);}
    });
  }
  renderAdmin = async function(){
    requireAdmin();
    try{
      const rows=await apiRequest('/api/admin/comics');
      const orderedRows=(rows||[]).map((row,index)=>({row,index,order:row.sort_order===null||row.sort_order===undefined?index*10:Number(row.sort_order)})).sort((a,b)=>a.order-b.order||a.index-b.index).map(x=>x.row);
      library=orderedRows.map(c=>({id:String(c.id),dbId:c.id,slug:c.slug,title:c.title||'Untitled comic',description:c.description||'',published:(c.status||'draft')==='published',sort_order:c.sort_order,cover:mediaUrl(getCoverValue(c)),pages:[],remote:true,raw:c}));
      cloudMode=true;
    }catch(err){alert(`Could not load the shared comic library: ${err.message}`);return;}
    const list=$('adminList');list.innerHTML='';
    $('editorPanel').hidden=true;document.querySelector('.add-panel').hidden=true;const oldNote=document.querySelector('.admin-footnote');if(oldNote)oldNote.hidden=true;
    library.forEach((c,i)=>{
      const item=document.createElement('div');item.className='admin-item';
      item.innerHTML=`${c.cover?`<img class="admin-thumb" src="${safe(c.cover)}" alt="">`:'<div class="admin-thumb"></div>'}<div><h3>${safe(c.title)}</h3><p>${safe(c.published?'PUBLIC':'DRAFT')} · ${safe(c.description)}</p></div><div class="admin-controls"><span class="status ${c.published?'live':''}">${c.published?'● PUBLIC':'○ DRAFT'}</span><button class="mini-btn" data-action="up" data-id="${safe(c.id)}" ${i===0?'disabled':''} title="Move up on homepage" aria-label="Move ${safe(c.title)} up">↑</button><button class="mini-btn" data-action="down" data-id="${safe(c.id)}" ${i===library.length-1?'disabled':''} title="Move down on homepage" aria-label="Move ${safe(c.title)} down">↓</button><button class="mini-btn" data-action="toggle" data-id="${safe(c.id)}">${c.published?'Unpublish':'Publish'}</button><button class="mini-btn" data-action="edit" data-id="${safe(c.id)}">Edit details</button><button class="mini-btn" data-action="chapters" data-id="${safe(c.id)}">Manage chapters</button></div>`;
      list.append(item);
    });
    addComicCreateUI();
  };
  async function openChapterManager(comic){
    requireAdmin();managedComic=comic;managedChapter=null;
    const panel=$('chapterManagerPanel');panel.hidden=false;
    panel.innerHTML=`<div class="manager-toolbar"><div><p class="eyebrow">CHAPTER WORKSPACE</p><h2>${safe(comic.title)} · Chapters</h2><p class="manager-hint">Create chapters, set their thumbnails and publication status, then upload and reorder pages.</p></div><button id="managerClose" class="manager-secondary" type="button">Close</button></div>
      <form id="chapterCreateForm" class="manager-form">
        <label>Chapter number<input id="newChapterNumber" type="number" min="1" step="1" required></label>
        <label>Chapter title<input id="newChapterTitle" required maxlength="160" placeholder="Chapter title"></label>
        <label>Chapter slug<input id="newChapterSlug" required maxlength="100" placeholder="chapter-title"></label>
        <label>Initial status<select id="newChapterStatus"><option value="draft">Draft</option><option value="published">Published</option></select></label>
        <label class="wide">Description<textarea id="newChapterDescription" rows="2" maxlength="1000"></textarea></label>
        <label class="wide">Chapter thumbnail<input id="newChapterThumbnail" type="file" accept="image/jpeg,image/png,image/webp,image/avif"></label>
        <div class="wide"><button class="solid-button" type="submit">Create chapter</button></div>
      </form>
      <div class="manager-toolbar"><h3>Existing chapters</h3><span class="manager-status">DRAFTS ARE ONLY VISIBLE TO YOU</span></div>
      <div id="managedChapterList" class="manager-list"></div>
      <div id="managedPagePanel"></div>`;
    panel.scrollIntoView({behavior:'smooth',block:'start'});
    $('managerClose').onclick=()=>{panel.hidden=true;managedComic=null;};
    $('newChapterTitle').addEventListener('input',()=>{if(!$('newChapterSlug').dataset.touched)$('newChapterSlug').value=slugify($('newChapterTitle').value);});
    $('newChapterSlug').addEventListener('input',()=>{$('newChapterSlug').dataset.touched='1';});
    $('chapterCreateForm').addEventListener('submit',createChapter);
    await loadManagedChapters();
  }
  async function loadManagedChapters(){
    requireAdmin();if(!managedComic)return;
    chapterRows=await apiRequest(`/api/admin/comics/${encodeURIComponent(managedComic.dbId)}/chapters`);
    const list=$('managedChapterList');list.innerHTML='';
    if(!chapterRows.length){list.innerHTML='<div class="manager-empty">No chapters yet. Create the first chapter above.</div>';return;}
    chapterRows.forEach((ch,i)=>{
      const row=document.createElement('div');row.className='manager-row';const thumb=ch.thumbnail_key?mediaUrl(ch.thumbnail_key):'';
      row.innerHTML=`${thumb?`<img src="${safe(thumb)}" alt="">`:'<div class="admin-thumb"></div>'}<div><strong>${String(ch.chapter_number).padStart(2,'0')} · ${safe(ch.title)}</strong><p>${safe(ch.description||'')} · <span class="manager-status ${ch.status==='published'?'live':''}">${safe(ch.status||'draft')}</span></p></div><div class="manager-row-actions"><button data-chapter-action="pages" data-id="${safe(ch.id)}">Pages</button><button data-chapter-action="edit" data-id="${safe(ch.id)}">Edit</button><button data-chapter-action="thumbnail" data-id="${safe(ch.id)}">Thumbnail</button><button data-chapter-action="toggle" data-id="${safe(ch.id)}">${ch.status==='published'?'Unpublish':'Publish'}</button><button class="danger" data-chapter-action="delete" data-id="${safe(ch.id)}">Delete</button></div>`;
      list.append(row);
    });
    list.onclick=async e=>{const b=e.target.closest('button[data-chapter-action]');if(!b)return;const ch=chapterRows.find(x=>String(x.id)===b.dataset.id);if(!ch)return;try{
      if(b.dataset.chapterAction==='pages'){managedChapter=ch;await renderManagedPages();}
      if(b.dataset.chapterAction==='thumbnail'){const picker=document.createElement('input');picker.type='file';picker.accept='image/jpeg,image/png,image/webp,image/avif';picker.onchange=async()=>{const file=picker.files[0];if(!file)return;try{const key=await uploadFile(file,`chapters/${ch.id}`);await apiRequest(`/api/admin/chapters/${encodeURIComponent(ch.id)}`,{method:'PATCH',body:JSON.stringify({thumbnail_key:key})});await loadManagedChapters();}catch(err){alert(`Could not update chapter thumbnail: ${err.message}`);}};picker.click();}
      if(b.dataset.chapterAction==='toggle'){await apiRequest(`/api/admin/chapters/${encodeURIComponent(ch.id)}`,{method:'PATCH',body:JSON.stringify({status:ch.status==='published'?'draft':'published'})});await loadManagedChapters();}
      if(b.dataset.chapterAction==='delete'){if(!confirm(`Delete chapter “${ch.title}” and its page records?`))return;await apiRequest(`/api/admin/chapters/${encodeURIComponent(ch.id)}`,{method:'DELETE'});if(String(managedChapter?.id)===String(ch.id))managedChapter=null;await loadManagedChapters();$('managedPagePanel').innerHTML='';}
      if(b.dataset.chapterAction==='edit')await editChapter(ch);
    }catch(err){alert(`Chapter action failed: ${err.message}`);}};
  }
  async function createChapter(e){
    e.preventDefault();try{requireAdmin();const chapter_number=Number($('newChapterNumber').value);if(!Number.isInteger(chapter_number)||chapter_number<1)throw new Error('Chapter number must be a positive whole number.');const body={comic_id:managedComic.dbId,chapter_number,slug:slugify($('newChapterSlug').value),title:$('newChapterTitle').value.trim(),description:$('newChapterDescription').value.trim(),status:$('newChapterStatus').value,sort_order:chapter_number};const rows=await apiRequest('/api/admin/chapters',{method:'POST',body:JSON.stringify(body)});const ch=Array.isArray(rows)?rows[0]:rows;if(!ch?.id)throw new Error('Chapter created but no chapter ID was returned.');const thumb=$('newChapterThumbnail').files[0];if(thumb){const key=await uploadFile(thumb,`chapters/${ch.id}`);await apiRequest(`/api/admin/chapters/${encodeURIComponent(ch.id)}`,{method:'PATCH',body:JSON.stringify({thumbnail_key:key})});}$('chapterCreateForm').reset();await loadManagedChapters();alert('Chapter created. You can now upload its pages.');}catch(err){alert(`Could not create chapter: ${err.message}`);}}
  async function editChapter(ch){
    const title=prompt('Chapter title:',ch.title||'');if(title===null)return;const description=prompt('Chapter description:',ch.description||'');if(description===null)return;const slug=prompt('Chapter URL slug:',ch.slug||slugify(title));if(slug===null)return;const numberRaw=prompt('Chapter number:',String(ch.chapter_number));if(numberRaw===null)return;const n=Number(numberRaw);if(!Number.isInteger(n)||n<1)throw new Error('Chapter number must be a positive whole number.');await apiRequest(`/api/admin/chapters/${encodeURIComponent(ch.id)}`,{method:'PATCH',body:JSON.stringify({title:title.trim(),description:description.trim(),slug:slugify(slug),chapter_number:n,sort_order:n})});await loadManagedChapters();}
  async function renderManagedPages(){
    requireAdmin();if(!managedChapter)return;pageRows=await apiRequest(`/api/admin/chapters/${encodeURIComponent(managedChapter.id)}/pages`);
    const holder=$('managedPagePanel');holder.innerHTML=`<div class="manager-toolbar"><div><p class="eyebrow">PAGE EDITOR</p><h3>${safe(managedChapter.title)} · Pages</h3><p class="manager-hint">Choose multiple images in reading order. Files upload to R2; page records are saved in Supabase.</p></div><span class="manager-status">${pageRows.length} PAGES</span></div>
      <form id="chapterPageUploadForm" class="manager-form"><label class="wide">Upload page images<input id="chapterPageFiles" type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" multiple required></label><label class="wide">Alt text prefix<input id="chapterPageAlt" maxlength="180" placeholder="Optional description for each page"></label><div class="wide"><button class="solid-button" type="submit">Upload pages in selected order</button></div></form>
      <div id="managedPageList" class="manager-list"></div>`;
    const list=$('managedPageList');
    if(!pageRows.length)list.innerHTML='<div class="manager-empty">No pages uploaded yet.</div>';
    pageRows.forEach((pg,i)=>{const key=pg.object_key||'';const row=document.createElement('div');row.className='manager-row';row.innerHTML=`<img class="manager-page-thumb" src="${safe(mediaUrl(key))}" alt=""><div><strong>Page ${pg.page_number}</strong><p>${safe(pg.alt_text||'')} · ${safe(key.split('/').pop())}</p></div><div class="manager-row-actions"><button data-page-action="up" data-id="${safe(pg.id)}" ${i===0?'disabled':''}>↑</button><button data-page-action="down" data-id="${safe(pg.id)}" ${i===pageRows.length-1?'disabled':''}>↓</button><button class="danger" data-page-action="delete" data-id="${safe(pg.id)}">Delete</button></div>`;list.append(row);});
    list.onclick=async e=>{const b=e.target.closest('button[data-page-action]');if(!b)return;const index=pageRows.findIndex(x=>String(x.id)===b.dataset.id);if(index<0)return;const order=pageRows.map(x=>x.id);if(b.dataset.pageAction==='delete'){if(!confirm(`Delete page ${pageRows[index].page_number}?`))return;try{await apiRequest(`/api/admin/pages/${encodeURIComponent(pageRows[index].id)}`,{method:'DELETE'});await renderManagedPages();}catch(err){alert(err.message);}return;}if(b.dataset.pageAction==='up'&&index>0)[order[index-1],order[index]]=[order[index],order[index-1]];else if(b.dataset.pageAction==='down'&&index<order.length-1)[order[index+1],order[index]]=[order[index],order[index+1]];else return;try{await apiRequest(`/api/admin/chapters/${encodeURIComponent(managedChapter.id)}/reorder`,{method:'POST',body:JSON.stringify({page_ids:order})});await renderManagedPages();}catch(err){alert(`Could not reorder pages: ${err.message}`);}};
    $('chapterPageUploadForm').addEventListener('submit',uploadChapterPages);
  }
  async function uploadChapterPages(e){
    e.preventDefault();try{requireAdmin();const files=Array.from($('chapterPageFiles').files||[]);if(!files.length)return;let next=pageRows.reduce((m,p)=>Math.max(m,Number(p.page_number)||0),0)+1;const prefix=$('chapterPageAlt').value.trim();const btn=e.submitter; if(btn){btn.disabled=true;btn.textContent='Uploading…';}
      for(const file of files){const key=await uploadFile(file,`chapters/${managedChapter.id}`);await apiRequest('/api/admin/pages',{method:'POST',body:JSON.stringify({comic_id:managedComic.dbId,chapter_id:managedChapter.id,page_number:next,object_key:key,alt_text:prefix?`${prefix} — page ${next}`:`Page ${next}`})});next++;}
      await renderManagedPages();alert(`${files.length} page(s) uploaded.`);
    }catch(err){alert(`Page upload stopped: ${err.message}`);}finally{const b=$('chapterPageUploadForm')?.querySelector('button[type="submit"]');if(b){b.disabled=false;b.textContent='Upload pages in selected order';}}
  }
  // Intercept the original card actions so only the authenticated, shared manager handles them.
  $('adminList').addEventListener('click',async e=>{
    const b=e.target.closest('button[data-action]');if(!b||!authSession)return;
    const comic=library.find(c=>String(c.id)===String(b.dataset.id));if(!comic)return;
    e.preventDefault();e.stopImmediatePropagation();
    try{
      if(b.dataset.action==='chapters'){await openChapterManager(comic);return;}
      if(b.dataset.action==='up'||b.dataset.action==='down'){
        const ordered=[...library];
        const index=ordered.findIndex(item=>String(item.id)===String(comic.id));
        const target=index+(b.dataset.action==='up'?-1:1);
        if(index<0||target<0||target>=ordered.length)return;
        [ordered[index],ordered[target]]=[ordered[target],ordered[index]];
        b.disabled=true;b.textContent='…';
        try{
          for(let position=0;position<ordered.length;position++){
            const item=ordered[position],nextOrder=(position+1)*10;
            await apiRequest(`/api/admin/comics/${encodeURIComponent(item.dbId)}`,{method:'PATCH',body:JSON.stringify({sort_order:nextOrder})});
            item.sort_order=nextOrder;if(item.raw)item.raw.sort_order=nextOrder;
          }
          library=ordered;
          await renderAdmin();
        }catch(reorderError){
          alert(`Could not save homepage order: ${reorderError.message}. Reloading the saved order.`);
          await renderAdmin();
        }
        return;
      }
      if(b.dataset.action==='toggle'){await apiRequest(`/api/admin/comics/${encodeURIComponent(comic.dbId)}`,{method:'PATCH',body:JSON.stringify({status:comic.published?'draft':'published'})});await renderAdmin();return;}
      if(b.dataset.action==='edit'){
        remoteSelectedComic=comic;$('remoteEditorTitle').textContent=`Edit · ${comic.title}`;$('remoteTitle').value=comic.title;$('remoteDescription').value=comic.description;$('remoteCover').value='';$('remoteCoverSummary').textContent='No new thumbnail selected';$('remoteCoverPreview').src=comic.cover||'';$('coverCropX').value=50;$('coverCropY').value=50;updateCoverCropPreview();$('remoteEditorPanel').hidden=false;$('remoteEditorPanel').scrollIntoView({behavior:'smooth'});
      }
    }catch(err){alert(err.message);}
  },true);
  // The earlier frontend used cover_key; the actual table column is thumbnail_key.
  $('remoteStoryForm').addEventListener('submit',async e=>{
    if(!authSession||!remoteSelectedComic)return;
    e.preventDefault();e.stopImmediatePropagation();
    const id=remoteSelectedComic.dbId;const body={title:$('remoteTitle').value.trim(),description:$('remoteDescription').value.trim()};const file=$('remoteCover').files[0];
    try{if(file){const cropped=await cropCoverSquare(file,Number($('coverCropX').value),Number($('coverCropY').value));const upload=await apiRequest(`/api/admin/upload?folder=${encodeURIComponent(`comics/${id}`)}`,{method:'POST',headers:{'Content-Type':'image/jpeg'},body:cropped});body.thumbnail_key=upload.key;}await apiRequest(`/api/admin/comics/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify(body)});$('remoteEditorPanel').hidden=true;await renderAdmin();alert('Shared comic details saved.');}
    catch(err){alert(`Could not save comic details: ${err.message}`);}
  },true);
  $('signOutBtn').addEventListener('click',()=>{$('chapterManagerPanel').hidden=true;$('sharedComicCreate').hidden=true;});
})();

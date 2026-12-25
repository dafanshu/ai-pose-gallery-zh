// Same-origin frontend; public requests never include the private Worker hostname.
export default {async fetch(request,env){
 const path=new URL(request.url).pathname;
 if(path.startsWith('/api/')) return env.GALLERY.fetch(request);
 return env.ASSETS.fetch(request);
}};

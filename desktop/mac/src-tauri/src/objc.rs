// The few public AppKit calls Tauri has no setting for go through the Objective-C
// runtime here, so no further crate is needed.
use std::ffi::{c_char, c_void, CStr};

pub type Id = *mut c_void;

#[link(name = "objc")]
extern "C" {
    fn objc_getClass(name: *const c_char) -> Id;
    fn sel_registerName(name: *const c_char) -> Id;
    fn objc_msgSend();
}

// Safety: the caller names a method that exists and whose arguments and result match F.
pub unsafe fn message<F: Copy>() -> F {
    std::mem::transmute_copy(&(objc_msgSend as unsafe extern "C" fn()))
}

pub fn sel(name: &CStr) -> Id {
    unsafe { sel_registerName(name.as_ptr()) }
}

pub fn class(name: &CStr) -> Id {
    unsafe { objc_getClass(name.as_ptr()) }
}

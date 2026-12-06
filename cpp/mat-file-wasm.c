// JSLAB - mat-file-wasm.c
// Author: Milos Petrasinovic <mpetrasinovic@prdc.rs>
// PR-DC, Republic of Serbia
// info@prdc.rs
// --------------------

#include <emscripten/emscripten.h>
#ifdef JSL_MAT73_HDF5
#include <hdf5.h>
#include <stdio.h>
#include <string.h>

/* MATLAB stores enumeration field names as sequences of fixed-width ASCII characters. */
EMSCRIPTEN_KEEPALIVE
int jsl_mat73_enum_fields(const char* filename, const char* paths, size_t count) {
  const char* fields[] = {
    "EnumerationInstanceTag", "ClassName", "ValueNames", "Values", "ValueIndices", "BuiltinClassName"
  };
  const hsize_t field_count = sizeof(fields) / sizeof(*fields);
  hvl_t values[sizeof(fields) / sizeof(*fields)];
  for(size_t i = 0; i < field_count; ++i) {
    values[i].len = strlen(fields[i]);
    values[i].p = (void*)fields[i];
  }

  const hid_t file = H5Fopen(filename, H5F_ACC_RDWR, H5P_DEFAULT);
  if(file < 0) return -1;
  const hid_t space = H5Screate_simple(1, &field_count, NULL);
  const hid_t type = H5Tvlen_create(H5T_C_S1);
  int result = space < 0 || type < 0 ? -1 : 0;
  for(size_t i = 0; result == 0 && i < count; ++i) {
    if(H5Adelete_by_name(file, paths, "MATLAB_fields", H5P_DEFAULT) < 0) {
      result = -1;
      break;
    }
    const hid_t attr = H5Acreate_by_name(file, paths, "MATLAB_fields", type, space,
      H5P_DEFAULT, H5P_DEFAULT, H5P_DEFAULT);
    if(attr < 0) {
      result = -1;
      break;
    }
    if(H5Awrite(attr, type, values) < 0) result = -1;
    if(H5Aclose(attr) < 0) result = -1;
    paths += strlen(paths) + 1;
  }
  if(type >= 0 && H5Tclose(type) < 0) result = -1;
  if(space >= 0 && H5Sclose(space) < 0) result = -1;
  return H5Fclose(file) < 0 ? -1 : result;
}

/* Keep the previous object linked because other datasets may refer to it by address. */
EMSCRIPTEN_KEEPALIVE
int jsl_mat73_relocate(const char* filename, const char* name) {
  const hid_t file = H5Fopen(filename, H5F_ACC_RDWR, H5P_DEFAULT);
  if(file < 0) return -1;
  const htri_t exists = H5Lexists(file, name, H5P_DEFAULT);
  int result = exists < 0 ? -1 : 0;
  if(exists > 0) {
    const htri_t has_group = H5Lexists(file, "/#refs#", H5P_DEFAULT);
    hid_t refs = -1;
    if(has_group > 0) refs = H5Gopen2(file, "/#refs#", H5P_DEFAULT);
    if(has_group == 0) refs = H5Gcreate2(file, "/#refs#", H5P_DEFAULT, H5P_DEFAULT, H5P_DEFAULT);
    result = -1;
    if(refs >= 0) {
      char link[40];
      H5G_info_t info;
      unsigned long long index = H5Gget_info(refs, &info) >= 0 ? info.nlinks : 0;
      for(;; ++index) {
        snprintf(link, sizeof(link), "jslab_replaced_%llu", index);
        const htri_t taken = H5Lexists(refs, link, H5P_DEFAULT);
        if(taken <= 0) {
          if(taken == 0 && H5Lmove(file, name, refs, link, H5P_DEFAULT, H5P_DEFAULT) >= 0) result = 1;
          break;
        }
      }
      if(H5Gclose(refs) < 0) result = -1;
    }
  }
  return H5Fclose(file) < 0 ? -1 : result;
}

#else
#include <matio.h>
#include <stdint.h>

EMSCRIPTEN_KEEPALIVE
mat_t* jsl_mat_open(const char* file, int mode) {
  if(mode == 2) return Mat_CreateVer(file, NULL, MAT_FT_MAT5);
  return Mat_Open(file, mode == 1 ? MAT_ACC_RDWR : MAT_ACC_RDONLY);
}

EMSCRIPTEN_KEEPALIVE
int jsl_mat_replace(mat_t* file, matvar_t* value, int compressed) {
  matvar_t* existing = Mat_VarReadInfo(file, value->name);
  if(existing) {
    Mat_VarFree(existing);
    const int status = Mat_VarDelete(file, value->name);
    if(status) return status;
  }
  return Mat_VarWrite(file, value, compressed ? MAT_COMPRESSION_ZLIB : MAT_COMPRESSION_NONE);
}

EMSCRIPTEN_KEEPALIVE
void jsl_mat_metadata(const matvar_t* value, uint32_t* info) {
  const mat_complex_split_t* complex = value->isComplex ? value->data : NULL;
  info[0] = value->rank;
  info[1] = (uintptr_t)value->dims;
  info[2] = value->nbytes;
  info[3] = value->class_type;
  info[4] = value->data_type;
  info[5] = (value->isLogical ? MAT_F_LOGICAL : 0) | (value->isComplex ? MAT_F_COMPLEX : 0) |
    (value->isGlobal ? MAT_F_GLOBAL : 0);
  info[6] = (uintptr_t)value->name;
  info[7] = (uintptr_t)(complex ? complex->Re : value->data);
  info[8] = (uintptr_t)(complex ? complex->Im : NULL);
  info[9] = value->class_type == MAT_C_STRUCT ? Mat_VarGetNumberOfFields(value) : 0;
}

EMSCRIPTEN_KEEPALIVE
matvar_t* jsl_mat_array(const char* name, int type, int storage, int rank, size_t* dims,
    const void* real, const void* imaginary, int flags) {
  mat_complex_split_t split = { (void*)real, (void*)imaginary };
  return Mat_VarCreate(name, (enum matio_classes)type, (enum matio_types)storage, rank, dims,
    flags & MAT_F_COMPLEX ? (void*)&split : (void*)real, flags);
}
#endif

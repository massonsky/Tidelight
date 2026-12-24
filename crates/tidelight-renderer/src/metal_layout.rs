// Shared by the saver generator and offline compiler tests only.
use naga::{
    back::msl::{self, BindSamplerTarget, BindTarget, EntryPointResources},
    ResourceBinding,
};

pub fn options(name: &str) -> msl::Options {
    let mut bindings = EntryPointResources::default();
    for (binding, resource) in [
        BindTarget {
            buffer: Some(0),
            ..Default::default()
        },
        BindTarget {
            texture: Some(0),
            ..Default::default()
        },
        BindTarget {
            sampler: Some(BindSamplerTarget::Resource(0)),
            ..Default::default()
        },
    ]
    .into_iter()
    .enumerate()
    {
        bindings.resources.insert(
            ResourceBinding {
                group: 0,
                binding: binding as u32,
            },
            resource,
        );
    }
    msl::Options {
        lang_version: (2, 3),
        fake_missing_bindings: false,
        per_entry_point_map: [(name.to_owned(), bindings)].into(),
        ..Default::default()
    }
}

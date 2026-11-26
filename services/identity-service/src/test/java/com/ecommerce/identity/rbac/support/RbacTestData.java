package com.ecommerce.identity.rbac.support;

import org.springframework.jdbc.core.JdbcTemplate;

public final class RbacTestData {
    private RbacTestData() {
    }

    public static void resetAuthorizationData(JdbcTemplate jdbc) {
        jdbc.update("delete from auth_assignments");
        jdbc.update("delete from auth_item_children");
        jdbc.update("delete from auth_items");
        jdbc.update("""
                insert into auth_items (name, type, description, system_item, created_at, updated_at)
                values
                    ('CUSTOMER', 'ROLE', 'Customer role', true, now(), now()),
                    ('ADMIN', 'ROLE', 'Administrator role', true, now(), now()),
                    ('SUPER_ADMIN', 'ROLE', 'Super administrator role', true, now(), now()),
                    ('address.view', 'PERMISSION', 'View shipping addresses', true, now(), now()),
                    ('address.create', 'PERMISSION', 'Create shipping addresses', true, now(), now()),
                    ('address.update', 'PERMISSION', 'Update shipping addresses', true, now(), now()),
                    ('address.delete', 'PERMISSION', 'Delete shipping addresses', true, now(), now()),
                    ('address.set-default', 'PERMISSION', 'Set default shipping address', true, now(), now()),
                    ('cart.view', 'PERMISSION', 'View the current user cart', true, now(), now()),
                    ('cart.item.add', 'PERMISSION', 'Add products to the current user cart', true, now(), now()),
                    ('cart.item.update', 'PERMISSION', 'Update item quantities in the current user cart', true, now(), now()),
                    ('cart.item.remove', 'PERMISSION', 'Remove items from the current user cart', true, now(), now()),
                    ('cart.clear', 'PERMISSION', 'Clear the current user cart', true, now(), now()),
                    ('favorite.manage', 'PERMISSION', 'Manage product favorites for the current user', true, now(), now()),
                    ('product.view', 'PERMISSION', 'View all catalog products including soft-deleted items', true, now(), now()),
                    ('product.create', 'PERMISSION', 'Create catalog products', true, now(), now()),
                    ('product.update', 'PERMISSION', 'Update catalog products', true, now(), now()),
                    ('product.delete', 'PERMISSION', 'Soft delete or restore catalog products', true, now(), now()),
                    ('category.view', 'PERMISSION', 'View catalog categories in the admin console', true, now(), now()),
                    ('category.create', 'PERMISSION', 'Create catalog categories', true, now(), now()),
                    ('category.update', 'PERMISSION', 'Update catalog categories, display order, and visibility', true, now(), now()),
                    ('category.delete', 'PERMISSION', 'Delete unused catalog categories', true, now(), now()),
                    ('inventory.view', 'PERMISSION', 'View inventory stock levels', true, now(), now()),
                    ('inventory.update', 'PERMISSION', 'Adjust and set inventory stock quantities', true, now(), now()),
                    ('user.view', 'PERMISSION', 'View users', true, now(), now()),
                    ('user.status.update', 'PERMISSION', 'Update user status', true, now(), now()),
                    ('user.role.assign', 'PERMISSION', 'Assign user roles', true, now(), now()),
                    ('rbac.view', 'PERMISSION', 'View RBAC items', true, now(), now()),
                    ('rbac.manage', 'PERMISSION', 'Manage RBAC items', true, now(), now())
                """);
        jdbc.update("""
                insert into auth_item_children (parent_name, child_name)
                values
                    ('CUSTOMER', 'address.view'),
                    ('CUSTOMER', 'address.create'),
                    ('CUSTOMER', 'address.update'),
                    ('CUSTOMER', 'address.delete'),
                    ('CUSTOMER', 'address.set-default'),
                    ('CUSTOMER', 'cart.view'),
                    ('CUSTOMER', 'cart.item.add'),
                    ('CUSTOMER', 'cart.item.update'),
                    ('CUSTOMER', 'cart.item.remove'),
                    ('CUSTOMER', 'cart.clear'),
                    ('CUSTOMER', 'favorite.manage'),
                    ('ADMIN', 'user.view'),
                    ('ADMIN', 'user.status.update'),
                    ('ADMIN', 'user.role.assign'),
                    ('ADMIN', 'rbac.view'),
                    ('ADMIN', 'rbac.manage'),
                    ('ADMIN', 'product.view'),
                    ('ADMIN', 'product.create'),
                    ('ADMIN', 'product.update'),
                    ('ADMIN', 'product.delete'),
                    ('ADMIN', 'category.view'),
                    ('ADMIN', 'category.create'),
                    ('ADMIN', 'category.update'),
                    ('ADMIN', 'category.delete'),
                    ('ADMIN', 'inventory.view'),
                    ('ADMIN', 'inventory.update')
                """);
    }

    public static void resetDatabase(JdbcTemplate jdbc) {
        jdbc.update("delete from refresh_token_sessions");
        jdbc.update("delete from identity_profiles");
        jdbc.update("delete from identity_users");
        resetAuthorizationData(jdbc);
    }
}

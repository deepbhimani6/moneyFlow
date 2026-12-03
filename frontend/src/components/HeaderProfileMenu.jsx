import React, { useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
  Box,
  Avatar,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Typography,
  Divider,
  Chip,
  IconButton,
  Tooltip,
  CircularProgress,
} from "@mui/material";
import PersonIcon from "@mui/icons-material/Person";
import LogoutIcon from "@mui/icons-material/Logout";
import ManageAccountsIcon from "@mui/icons-material/ManageAccounts";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import PersonAddAlt1Icon from "@mui/icons-material/PersonAddAlt1";
import CloseIcon from "@mui/icons-material/Close";
import SwapHorizIcon from "@mui/icons-material/SwapHoriz";
import ExitToAppIcon from "@mui/icons-material/ExitToApp";
import { useProfile } from "../context/ProfileContext";
import { useAuth } from "../context/AuthContext";

const getInitialsFromName = (name) => {
  if (!name) return "MF";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const HeaderProfileMenu = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { profile, initials } = useProfile();
  const {
    logout,
    logoutAll,
    switchAccount,
    removeAccount,
    openAddAccountModal,
    user,
    accounts,
  } = useAuth();

  const [anchorEl, setAnchorEl] = useState(null);
  const [switchingId, setSwitchingId] = useState(null);
  const open = Boolean(anchorEl);

  const currentId = String(user?._id || profile?._id || "");
  const currentEmail = (profile?.email || user?.email || "").toLowerCase().trim();
  const isAdmin =
    currentEmail === "deepbhimani6@gmail.com" ||
    profile?.role === "Admin" ||
    user?.role === "Admin";

  const otherAccounts = (accounts || []).filter((acc) => acc.id !== currentId);
  const hasMultipleAccounts = otherAccounts.length > 0;

  const handleClick = (event) => {
    setAnchorEl(event.currentTarget);
  };

  const handleClose = () => {
    if (switchingId) return;
    setAnchorEl(null);
  };

  const handleNavigate = (path) => {
    handleClose();
    navigate(path);
  };

  const navigateSafelyAfterSwitch = () => {
    if (/^\/members\/[^/]+/.test(location.pathname) || location.pathname === "/users") {
      navigate("/dashboard", { replace: true });
    }
  };

  const handleSwitchAccount = async (accountId) => {
    if (switchingId) return;
    setSwitchingId(accountId);
    const res = await switchAccount(accountId);
    setSwitchingId(null);
    setAnchorEl(null);
    if (res?.success) {
      navigateSafelyAfterSwitch();
    }
  };

  const handleRemoveAccount = async (e, accountId) => {
    e.stopPropagation();
    await removeAccount(accountId);
  };

  const handleAddAccount = () => {
    setAnchorEl(null);
    openAddAccountModal({ mode: "login" });
  };

  const handleLogoutCurrent = async () => {
    setAnchorEl(null);
    const res = await logout();
    if (res?.switched) {
      navigateSafelyAfterSwitch();
    } else {
      navigate("/login", { replace: true });
    }
  };

  const handleLogoutAll = () => {
    setAnchorEl(null);
    logoutAll();
    navigate("/login", { replace: true });
  };

  return (
    <>
      <Box
        onClick={handleClick}
        role="button"
        tabIndex={0}
        aria-label="Account profile menu"
        aria-controls={open ? "profile-menu" : undefined}
        aria-haspopup="true"
        aria-expanded={open ? "true" : undefined}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          cursor: "pointer",
          maxWidth: { md: 200 },
          p: 0.5,
          pl: { md: 0.75 },
          pr: { md: 1.25 },
          borderRadius: "24px",
          transition: "all 0.2s ease-in-out",
          backgroundColor: open ? "rgba(25, 118, 210, 0.13)" : "rgba(25, 118, 210, 0.07)",
          border: open ? "1px solid rgba(25, 118, 210, 0.32)" : "1px solid rgba(25, 118, 210, 0.18)",
          boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
          "&:hover": {
            backgroundColor: "rgba(25, 118, 210, 0.14)",
            borderColor: "rgba(25, 118, 210, 0.36)",
            boxShadow: "0 2px 8px rgba(25, 118, 210, 0.15)",
          },
          "&:focus-visible": {
            outline: "2px solid #1976d2",
          },
        }}
      >
        <Avatar
          alt={profile?.fullName || "User"}
          sx={{
            width: 36,
            height: 36,
            bgcolor: profile?.avatarColor || "primary.main",
            color: "#ffffff",
            fontSize: "0.95rem",
            fontWeight: 700,
            boxShadow: "0 2px 6px rgba(0,0,0,0.12)",
            border: "2px solid #ffffff",
            flexShrink: 0,
          }}
        >
          {initials}
        </Avatar>

        {/* Name on medium screens and up */}
        <Box
          sx={{
            display: { xs: "none", md: "flex" },
            flexDirection: "column",
            alignItems: "flex-start",
            textAlign: "left",
            minWidth: 0,
            flex: 1,
            overflow: "hidden",
          }}
        >
          <Typography
            variant="body2"
            sx={{
              fontWeight: 700,
              lineHeight: 1.2,
              color: "text.primary",
              width: "100%",
              textTransform: "capitalize",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              display: "block",
            }}
          >
            {profile?.fullName || "User"}
          </Typography>
          {profile?.email && (
            <Typography
              variant="caption"
              sx={{
                color: "text.secondary",
                fontSize: "0.72rem",
                lineHeight: 1.2,
                width: "100%",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                display: "block",
              }}
            >
              {profile.email}
            </Typography>
          )}
        </Box>

        <ArrowDropDownIcon
          sx={{
            display: { xs: "none", md: "block" },
            color: "text.secondary",
            fontSize: 20,
            flexShrink: 0,
            transition: "transform 0.2s",
            transform: open ? "rotate(180deg)" : "rotate(0deg)",
          }}
        />
      </Box>

      {/* Profile Dropdown Menu */}
      <Menu
        id="profile-menu"
        anchorEl={anchorEl}
        open={open}
        onClose={handleClose}
        transformOrigin={{ horizontal: "right", vertical: "top" }}
        anchorOrigin={{ horizontal: "right", vertical: "bottom" }}
        PaperProps={{
          elevation: 6,
          sx: {
            mt: 1.2,
            width: 292,
            maxWidth: "calc(100vw - 24px)",
            borderRadius: 2.5,
            border: "1px solid #e2e8f0",
            boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.05)",
            overflow: "hidden",
          },
        }}
      >
        {/* Active user preview header */}
        <Box
          sx={{
            p: 2,
            background: "linear-gradient(135deg, rgba(25, 118, 210, 0.07) 0%, rgba(156, 39, 176, 0.04) 100%)",
            display: "flex",
            alignItems: "center",
            gap: 1.5,
          }}
        >
          <Avatar
            alt={profile?.fullName || "User"}
            sx={{
              width: 44,
              height: 44,
              bgcolor: profile?.avatarColor || "primary.main",
              color: "#ffffff",
              fontSize: "1.05rem",
              fontWeight: 700,
              boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
              border: "2px solid #ffffff",
              flexShrink: 0,
            }}
          >
            {initials}
          </Avatar>
          <Box sx={{ overflow: "hidden", flex: 1, minWidth: 0 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700, textTransform: "capitalize" }} noWrap>
                {profile?.fullName || "User"}
              </Typography>
              <Chip
                label="Active"
                size="small"
                color="success"
                sx={{
                  height: 18,
                  fontSize: "0.65rem",
                  fontWeight: 700,
                  "& .MuiChip-label": { px: 0.75 },
                }}
              />
            </Box>
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }} noWrap>
              {profile?.email || "user@example.com"}
            </Typography>
          </Box>
        </Box>

        {/* Quick Account Switcher Section */}
        <Box sx={{ px: 2, pt: 1.25, pb: 0.5, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <Typography
            variant="caption"
            sx={{
              fontWeight: 700,
              color: "text.secondary",
              textTransform: "uppercase",
              letterSpacing: "0.04em",
              display: "flex",
              alignItems: "center",
              gap: 0.5,
            }}
          >
            <SwapHorizIcon sx={{ fontSize: 15 }} />
            {hasMultipleAccounts ? "Switch Account" : "Accounts"}
          </Typography>
        </Box>

        {otherAccounts.map((acc) => {
          const accName = acc.user?.fullName || acc.user?.username || "User";
          const accEmail = acc.user?.email || "";
          const isSwitching = switchingId === acc.id;

          return (
            <MenuItem
              key={acc.id}
              onClick={() => handleSwitchAccount(acc.id)}
              disabled={Boolean(switchingId)}
              sx={{
                py: 1,
                px: 2,
                display: "flex",
                alignItems: "center",
                gap: 1.25,
                "&:hover": { bgcolor: "rgba(25, 118, 210, 0.08)" },
              }}
            >
              <Avatar
                sx={{
                  width: 32,
                  height: 32,
                  bgcolor: acc.user?.avatarColor || "primary.main",
                  color: "#ffffff",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                {getInitialsFromName(accName)}
              </Avatar>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography
                  variant="body2"
                  sx={{ fontWeight: 600, fontSize: "0.85rem", textTransform: "capitalize" }}
                  noWrap
                >
                  {accName}
                </Typography>
                {accEmail && (
                  <Typography variant="caption" sx={{ color: "text.secondary", display: "block", fontSize: "0.72rem" }} noWrap>
                    {accEmail}
                  </Typography>
                )}
              </Box>
              {isSwitching ? (
                <CircularProgress size={16} />
              ) : (
                <Tooltip title="Remove from this device">
                  <IconButton
                    size="small"
                    aria-label={`Remove ${accName}`}
                    onClick={(e) => handleRemoveAccount(e, acc.id)}
                    sx={{
                      color: "text.secondary",
                      "&:hover": { color: "error.main", bgcolor: "rgba(211, 47, 47, 0.08)" },
                    }}
                  >
                    <CloseIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </Tooltip>
              )}
            </MenuItem>
          );
        })}

        <MenuItem
          onClick={handleAddAccount}
          disabled={Boolean(switchingId)}
          sx={{
            py: 1,
            px: 2,
            display: "flex",
            alignItems: "center",
            gap: 1.25,
            color: "primary.main",
            "&:hover": { bgcolor: "rgba(25, 118, 210, 0.08)" },
          }}
        >
          <ListItemIcon sx={{ color: "primary.main", minWidth: "auto" }}>
            <PersonAddAlt1Icon fontSize="small" />
          </ListItemIcon>
          <ListItemText
            primary="Add another account"
            primaryTypographyProps={{ fontWeight: 600, fontSize: "0.86rem", color: "primary.main" }}
            sx={{ m: 0 }}
          />
        </MenuItem>

        <Divider sx={{ my: 0.75 }} />

        <MenuItem
          onClick={() => handleNavigate("/profile")}
          sx={{
            py: 1.1,
            px: 2,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            "&:hover": { bgcolor: "rgba(25, 118, 210, 0.08)" },
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flex: 1, minWidth: 0 }}>
            <ListItemIcon sx={{ color: "primary.main", minWidth: "auto" }}>
              <PersonIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText
              primary="My Profile"
              secondary="Manage account & profile"
              primaryTypographyProps={{ fontWeight: 600, fontSize: "0.9rem" }}
              secondaryTypographyProps={{ fontSize: "0.75rem" }}
              sx={{ m: 0 }}
            />
          </Box>
          <ChevronRightIcon sx={{ color: "text.secondary", fontSize: 18, ml: 1, flexShrink: 0 }} />
        </MenuItem>

        {isAdmin && (
          <MenuItem
            onClick={() => handleNavigate("/users")}
            sx={{
              py: 1.1,
              px: 2,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              "&:hover": { bgcolor: "rgba(25, 118, 210, 0.08)" },
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flex: 1, minWidth: 0 }}>
              <ListItemIcon sx={{ color: "primary.main", minWidth: "auto" }}>
                <ManageAccountsIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText
                primary="Manage Users"
                secondary="Admin user directory"
                primaryTypographyProps={{ fontWeight: 600, fontSize: "0.9rem" }}
                secondaryTypographyProps={{ fontSize: "0.75rem" }}
                sx={{ m: 0 }}
              />
            </Box>
            <ChevronRightIcon sx={{ color: "text.secondary", fontSize: 18, ml: 1, flexShrink: 0 }} />
          </MenuItem>
        )}

        <Divider sx={{ my: 0.5 }} />

        <MenuItem
          onClick={handleLogoutCurrent}
          sx={{
            py: 1.1,
            px: 2,
            display: "flex",
            alignItems: "center",
            gap: 1.5,
            color: "error.main",
            "&:hover": { bgcolor: "rgba(211, 47, 47, 0.08)" },
          }}
        >
          <ListItemIcon sx={{ color: "error.main", minWidth: "auto" }}>
            <LogoutIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText
            primary={hasMultipleAccounts ? "Sign Out of This Account" : "Sign Out"}
            primaryTypographyProps={{ fontWeight: 600, fontSize: "0.88rem", color: "error.main" }}
            sx={{ m: 0 }}
          />
        </MenuItem>

        {hasMultipleAccounts && (
          <MenuItem
            onClick={handleLogoutAll}
            sx={{
              py: 1,
              px: 2,
              display: "flex",
              alignItems: "center",
              gap: 1.5,
              color: "text.secondary",
              "&:hover": { bgcolor: "rgba(211, 47, 47, 0.06)", color: "error.main" },
            }}
          >
            <ListItemIcon sx={{ color: "inherit", minWidth: "auto" }}>
              <ExitToAppIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText
              primary="Sign Out of All Accounts"
              primaryTypographyProps={{ fontWeight: 600, fontSize: "0.84rem" }}
              sx={{ m: 0 }}
            />
          </MenuItem>
        )}
      </Menu>
    </>
  );
};

export default HeaderProfileMenu;

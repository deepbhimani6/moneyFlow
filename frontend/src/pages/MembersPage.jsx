import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Box, Typography, Button, Paper, Checkbox, FormControlLabel, Chip, IconButton, Menu, MenuItem, CircularProgress, TablePagination, Tooltip, Alert, Dialog, DialogTitle, DialogContent, DialogActions, Divider, Fab, Stack, Avatar } from "@mui/material";
import PersonAddIcon from "@mui/icons-material/PersonAdd";
import EditIcon from "@mui/icons-material/Edit";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import SendIcon from "@mui/icons-material/Send";
import FilterListIcon from "@mui/icons-material/FilterList";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import CloseIcon from "@mui/icons-material/Close";
import EmailOutlinedIcon from "@mui/icons-material/EmailOutlined";
import PhoneOutlinedIcon from "@mui/icons-material/PhoneOutlined";
import { memberService } from "../services/api";
import AppToast from "../components/AppToast";
import { useProfile } from "../context/ProfileContext";
import { useAuth } from "../context/AuthContext";
import InviteMemberModal from "../modals/InviteMemberModal";
import EditMemberModal from "../modals/EditMemberModal";
import DeleteConfirmModal from "../modals/DeleteConfirmModal";
import MemberFilterModal from "../modals/MemberFilterModal";
import { formatDate, formatAmount, capitalizeName, isCurrentLoggedInUser } from "../utils/formatters";

const TABLE_RADIUS = 10;

const initialFilters = {
  selectedIds: [],
  status: "All",
  keyword: "",
  inviteStartDate: "",
  inviteEndDate: "",
  joinStartDate: "",
  joinEndDate: "",
};

const MembersPage = () => {
  const navigate = useNavigate();
  const { profile } = useProfile();
  const { user } = useAuth();
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState([]);

  // Filter State
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [filters, setFilters] = useState(initialFilters);

  // Modals
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [editingMember, setEditingMember] = useState(null);
  const [singleDeleteState, setSingleDeleteState] = useState({
    open: false,
    loadingSummary: false,
    member: null,
    summary: null,
    confirmWithEntries: false,
  });
  const [bulkDeleteState, setBulkDeleteState] = useState({
    open: false,
    loadingSummary: false,
    summary: null,
    confirmWithEntries: false,
  });
  const [actionLoading, setActionLoading] = useState(false);

  // Bulk actions menu
  const [bulkAnchorEl, setBulkAnchorEl] = useState(null);

  // Visible error/warning popup for bulk invite
  const [inviteErrorDialog, setInviteErrorDialog] = useState({
    open: false,
    title: "",
    message: "",
    missingMembers: [],
    validMembers: [],
    severity: "error",
  });
  const [confirmBulkInvite, setConfirmBulkInvite] = useState({ open: false, members: [] });
  const [sendingInviteId, setSendingInviteId] = useState(null);

  // Pagination
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // Sorting
  const [orderBy, setOrderBy] = useState("createdAt");
  const [order, setOrder] = useState("desc");

  const handleRequestSort = (property) => {
    const isAsc = orderBy === property && order === "asc";
    setOrder(isAsc ? "desc" : "asc");
    setOrderBy(property);
  };

  // Filter out the currently logged-in member from the table
  const displayedMembers = useMemo(() => {
    return members.filter((m) => !isCurrentLoggedInUser(m, profile, user));
  }, [members, profile, user]);

  // Active filters count
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (filters.selectedIds && filters.selectedIds.length > 0) count++;
    if (filters.status && filters.status !== "All") count++;
    if (filters.keyword && filters.keyword.trim()) count++;
    if (filters.inviteStartDate || filters.inviteEndDate) count++;
    if (filters.joinStartDate || filters.joinEndDate) count++;
    return count;
  }, [filters]);

  // Filtered members by member dropdown, status, keyword, and date ranges
  const filteredMembers = useMemo(() => {
    return displayedMembers.filter((m) => {
      // 1. Specific Members selection
      if (filters.selectedIds && filters.selectedIds.length > 0) {
        if (!filters.selectedIds.includes(m._id)) return false;
      }
      // 2. Status filter
      if (filters.status && filters.status !== "All") {
        const hasJoined = Boolean(m.hasLoggedIn || m.joinDate);
        if (filters.status === "Joined" && !hasJoined) return false;
        if (filters.status === "Invite Sent" && (hasJoined || !m.inviteSent)) return false;
        if (filters.status === "Pending" && (hasJoined || m.inviteSent)) return false;
      }
      // 3. Keyword filter
      if (filters.keyword && filters.keyword.trim()) {
        const kw = filters.keyword.trim().toLowerCase();
        const matches =
          (m.fullName || "").toLowerCase().includes(kw) ||
          (m.email || "").toLowerCase().includes(kw) ||
          (m.phoneNumber || "").toLowerCase().includes(kw) ||
          (m.username || "").toLowerCase().includes(kw);
        if (!matches) return false;
      }
      // 4. Invite Date range
      if (filters.inviteStartDate) {
        if (!m.lastInviteSentAt) return false;
        const d = new Date(m.lastInviteSentAt).setHours(0, 0, 0, 0);
        const start = new Date(filters.inviteStartDate).setHours(0, 0, 0, 0);
        if (d < start) return false;
      }
      if (filters.inviteEndDate) {
        if (!m.lastInviteSentAt) return false;
        const d = new Date(m.lastInviteSentAt).setHours(23, 59, 59, 999);
        const end = new Date(filters.inviteEndDate).setHours(23, 59, 59, 999);
        if (d > end) return false;
      }
      // 5. Join Date range (First Login)
      if (filters.joinStartDate) {
        const hasJoined = Boolean(m.hasLoggedIn || m.joinDate);
        if (!hasJoined || !m.joinDate) return false;
        const d = new Date(m.joinDate).setHours(0, 0, 0, 0);
        const start = new Date(filters.joinStartDate).setHours(0, 0, 0, 0);
        if (d < start) return false;
      }
      if (filters.joinEndDate) {
        const hasJoined = Boolean(m.hasLoggedIn || m.joinDate);
        if (!hasJoined || !m.joinDate) return false;
        const d = new Date(m.joinDate).setHours(23, 59, 59, 999);
        const end = new Date(filters.joinEndDate).setHours(23, 59, 59, 999);
        if (d > end) return false;
      }
      return true;
    });
  }, [displayedMembers, filters]);

  const sortedMembers = useMemo(() => {
    return [...filteredMembers].sort((a, b) => {
      let aVal = a[orderBy];
      let bVal = b[orderBy];

      if (orderBy === "joinDate" || orderBy === "createdAt" || orderBy === "lastInviteSentAt") {
        aVal = new Date(a[orderBy] || 0).getTime();
        bVal = new Date(b[orderBy] || 0).getTime();
      } else if (orderBy === "pendingReceiveAmount" || orderBy === "pendingPayAmount") {
        aVal = Number(a[orderBy]) || 0;
        bVal = Number(b[orderBy]) || 0;
      } else if (orderBy === "inviteSent") {
        const aStatus = (a.hasLoggedIn || a.joinDate) ? 2 : a.inviteSent ? 1 : 0;
        const bStatus = (b.hasLoggedIn || b.joinDate) ? 2 : b.inviteSent ? 1 : 0;
        aVal = aStatus;
        bVal = bStatus;
      } else if (typeof aVal === "string") {
        aVal = (aVal || "").toLowerCase();
        bVal = (bVal || "").toLowerCase();
      }

      if (aVal < bVal) return order === "asc" ? -1 : 1;
      if (aVal > bVal) return order === "asc" ? 1 : -1;
      return 0;
    });
  }, [filteredMembers, order, orderBy]);

  // Snackbar
  const [snackbar, setSnackbar] = useState({ open: false, message: "", severity: "success" });

  const fetchMembers = async () => {
    try {
      setLoading(true);
      const res = await memberService.getMembers();
      if (res.success) {
        setMembers(res.data);
      }
    } catch (err) {
      console.error("Failed to fetch members:", err);
      setSnackbar({ open: true, message: "Failed to load members from MongoDB", severity: "error" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMembers();

    const handleEntryCreated = () => {
      fetchMembers();
    };
    window.addEventListener("moneyflow-entry-created", handleEntryCreated);
    return () => window.removeEventListener("moneyflow-entry-created", handleEntryCreated);
  }, []);

  useEffect(() => {
    if (page > 0 && page * rowsPerPage >= filteredMembers.length) {
      setPage(Math.max(0, Math.ceil(filteredMembers.length / rowsPerPage) - 1));
    }
  }, [filteredMembers.length, page, rowsPerPage]);

  const selectableMembers = useMemo(() => {
    return filteredMembers.filter((m) => !isCurrentLoggedInUser(m, profile, user));
  }, [filteredMembers, profile, user]);

  const handleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedIds(selectableMembers.map((m) => m._id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleSelectOne = (id) => {
    const targetMember = members.find((m) => m._id === id);
    if (isCurrentLoggedInUser(targetMember, profile, user)) return;
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  // Open single member delete confirmation modal and fetch entry details
  const handleOpenSingleDelete = async (member) => {
    if (isCurrentLoggedInUser(member, profile, user)) {
      setSnackbar({
        open: true,
        message: "You cannot delete your logged-in account.",
        severity: "error",
      });
      return;
    }

    const memberHasEntries =
      (Number(member?.totalEntries) || 0) > 0 ||
      (Number(member?.pendingReceiveAmount) || 0) > 0 ||
      (Number(member?.pendingPayAmount) || 0) > 0;

    setSingleDeleteState({
      open: true,
      loadingSummary: true,
      member,
      confirmWithEntries: false,
      summary: memberHasEntries
        ? {
            hasEntries: true,
            entryCount: member.totalEntries || 1,
            totalAmount: (member.pendingReceiveAmount || 0) + (member.pendingPayAmount || 0),
            entries: [],
          }
        : null,
    });

    try {
      const res = await memberService.getEntriesSummary(member._id);
      if (res.success) {
        setSingleDeleteState((prev) => ({
          ...prev,
          loadingSummary: false,
          summary: res.data,
        }));
      } else {
        setSingleDeleteState((prev) => ({
          ...prev,
          loadingSummary: false,
          summary: memberHasEntries
            ? {
                hasEntries: true,
                entryCount: member.totalEntries || 1,
                totalAmount: (member.pendingReceiveAmount || 0) + (member.pendingPayAmount || 0),
                entries: [],
              }
            : { hasEntries: false, entryCount: 0, totalAmount: 0, entries: [] },
        }));
      }
    } catch (err) {
      console.error(err);
      setSingleDeleteState((prev) => ({
        ...prev,
        loadingSummary: false,
        summary: memberHasEntries
          ? {
              hasEntries: true,
              entryCount: member.totalEntries || 1,
              totalAmount: (member.pendingReceiveAmount || 0) + (member.pendingPayAmount || 0),
              entries: [],
            }
          : { hasEntries: false, entryCount: 0, totalAmount: 0, entries: [] },
      }));
    }
  };

  // Confirm delete single member (supports deleting member + associated entries when confirmed)
  const handleConfirmSingleDelete = async () => {
    if (!singleDeleteState.member) return;
    const memberHasEntries =
      singleDeleteState.summary?.hasEntries ||
      (Number(singleDeleteState.member?.totalEntries) || 0) > 0 ||
      (Number(singleDeleteState.member?.pendingReceiveAmount) || 0) > 0 ||
      (Number(singleDeleteState.member?.pendingPayAmount) || 0) > 0;

    if (memberHasEntries && !singleDeleteState.confirmWithEntries) {
      setSnackbar({
        open: true,
        message: "Please confirm deleting the member along with all associated entries.",
        severity: "warning",
      });
      return;
    }

    const deletedId = singleDeleteState.member._id;
    try {
      setActionLoading(true);
      const res = await memberService.deleteMember(deletedId, Boolean(memberHasEntries));
      setSnackbar({
        open: true,
        message: res.message || "Member deleted successfully.",
        severity: "success",
      });
      setSingleDeleteState({ open: false, loadingSummary: false, member: null, summary: null, confirmWithEntries: false });
      setSelectedIds((prev) => prev.filter((id) => id !== deletedId));
      setMembers((prev) => prev.filter((m) => m._id !== deletedId));
      fetchMembers();
    } catch (err) {
      setSnackbar({
        open: true,
        message: err.response?.data?.message || "Failed to delete member.",
        severity: "error",
      });
    } finally {
      setActionLoading(false);
    }
  };

  // Open bulk delete members confirmation modal and fetch entry details
  const handleOpenBulkDelete = async () => {
    setBulkAnchorEl(null);
    if (selectedIds.length === 0) return;

    const selectedMembers = members.filter((m) => selectedIds.includes(m._id));

    // Current logged-in user self-deletion protection
    const currentLoggedInSelected = selectedMembers.some((m) => isCurrentLoggedInUser(m, profile, user));
    if (currentLoggedInSelected) {
      setSnackbar({
        open: true,
        message: "You cannot delete your logged-in account.",
        severity: "error",
      });
      return;
    }

    const anySelectedHasEntries = selectedMembers.some(
      (m) =>
        (Number(m.totalEntries) || 0) > 0 ||
        (Number(m.pendingReceiveAmount) || 0) > 0 ||
        (Number(m.pendingPayAmount) || 0) > 0
    );

    setBulkDeleteState({
      open: true,
      loadingSummary: true,
      confirmWithEntries: false,
      summary: anySelectedHasEntries
        ? {
            hasEntries: true,
            entryCount: selectedMembers.reduce((acc, m) => acc + (Number(m.totalEntries) || 0), 0) || 1,
            totalAmount: selectedMembers.reduce((acc, m) => acc + (Number(m.pendingReceiveAmount) || 0) + (Number(m.pendingPayAmount) || 0), 0),
            memberSummary: selectedMembers.map((m) => ({
              _id: m._id,
              fullName: m.fullName,
              count: m.totalEntries || 0,
              totalAmount: (m.pendingReceiveAmount || 0) + (m.pendingPayAmount || 0),
            })),
          }
        : null,
    });

    try {
      const res = await memberService.getBulkEntriesSummary(selectedIds);
      if (res.success) {
        setBulkDeleteState((prev) => ({
          ...prev,
          loadingSummary: false,
          summary: res.data,
        }));
      } else {
        setBulkDeleteState((prev) => ({
          ...prev,
          loadingSummary: false,
          summary: anySelectedHasEntries
            ? {
                hasEntries: true,
                entryCount: 1,
                totalAmount: 0,
                memberSummary: [],
              }
            : { hasEntries: false, entryCount: 0, totalAmount: 0, memberSummary: [] },
        }));
      }
    } catch (err) {
      console.error(err);
      setBulkDeleteState((prev) => ({
        ...prev,
        loadingSummary: false,
        summary: anySelectedHasEntries
          ? {
              hasEntries: true,
              entryCount: 1,
              totalAmount: 0,
              memberSummary: [],
            }
          : { hasEntries: false, entryCount: 0, totalAmount: 0, memberSummary: [] },
      }));
    }
  };

  // Confirm bulk delete members (supports deleting selected members + associated entries when confirmed)
  const handleConfirmBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    const anySelectedHasEntries =
      bulkDeleteState.summary?.hasEntries ||
      selectedIds.some((id) => {
        const m = members.find((row) => row._id === id);
        return (
          (Number(m?.totalEntries) || 0) > 0 ||
          (Number(m?.pendingReceiveAmount) || 0) > 0 ||
          (Number(m?.pendingPayAmount) || 0) > 0
        );
      });

    if (anySelectedHasEntries && !bulkDeleteState.confirmWithEntries) {
      setSnackbar({
        open: true,
        message: "Please confirm deleting selected members along with all associated entries.",
        severity: "warning",
      });
      return;
    }

    const idsToDelete = [...selectedIds];
    try {
      setActionLoading(true);
      const res = await memberService.bulkDelete(idsToDelete, Boolean(anySelectedHasEntries));
      setSnackbar({
        open: true,
        message: res.message || `${idsToDelete.length} members deleted.`,
        severity: "success",
      });
      setBulkDeleteState({ open: false, loadingSummary: false, summary: null, confirmWithEntries: false });
      setSelectedIds([]);
      setMembers((prev) => prev.filter((m) => !idsToDelete.includes(m._id)));
      fetchMembers();
    } catch (err) {
      setSnackbar({
        open: true,
        message: err.response?.data?.message || "Failed bulk deletion.",
        severity: "error",
      });
    } finally {
      setActionLoading(false);
    }
  };

  // Send single invite link
  const handleSendInvite = async (id, memberEmail) => {
    try {
      setSendingInviteId(id);
      const res = await memberService.sendInvite(id);
      if (res.success) {
        setSnackbar({ open: true, message: `Invite sent to ${memberEmail}.`, severity: "success" });
        fetchMembers();
      } else {
        setSnackbar({ open: true, message: res.message || "Failed to send invite.", severity: "error" });
      }
    } catch (err) {
      setSnackbar({ open: true, message: err.response?.data?.message || err.message, severity: "error" });
    } finally {
      setSendingInviteId(null);
    }
  };

  // Execute actual bulk invite API call
  const executeBulkSendInvites = async (idsToSend) => {
    try {
      setActionLoading(true);
      const res = await memberService.bulkInvite(idsToSend);
      if (res.sentCount > 0) {
        setSnackbar({
          open: true,
          message: `Invites sent to ${res.sentCount} member(s).`,
          severity: "success",
        });
      } else {
        setSnackbar({
          open: true,
          message: res.message || "No invites were sent.",
          severity: res.failedCount > 0 ? "error" : "info",
        });
      }
      setSelectedIds([]);
      fetchMembers();
    } catch (err) {
      setSnackbar({
        open: true,
        message: err.response?.data?.message || "Failed to send invites.",
        severity: "error",
      });
    } finally {
      setActionLoading(false);
      setConfirmBulkInvite({ open: false, members: [] });
      setInviteErrorDialog((prev) => ({ ...prev, open: false }));
    }
  };

  // Bulk send invite links
  const handleBulkSendInvites = () => {
    setBulkAnchorEl(null);
    if (selectedIds.length === 0) return;

    const selectedMembers = members.filter((m) => selectedIds.includes(m._id));
    const alreadyJoinedMembers = selectedMembers.filter((m) => m.hasLoggedIn || m.joinDate);
    const pendingMembers = selectedMembers.filter((m) => !m.hasLoggedIn && !m.joinDate);
    const missingEmailMembers = pendingMembers.filter((m) => !m.email || !m.email.trim());
    const validEmailMembers = pendingMembers.filter((m) => m.email && m.email.trim());

    if (alreadyJoinedMembers.length > 0 && pendingMembers.length === 0) {
      setSnackbar({
        open: true,
        message: "Selected member(s) have already joined the app.",
        severity: "info",
      });
      return;
    }

    // Case 1: ALL selected pending members have no email set -> show prominent error popup
    if (missingEmailMembers.length > 0 && validEmailMembers.length === 0) {
      setInviteErrorDialog({
        open: true,
        title: "Cannot Send Invite Links",
        message: `Invite links could not be sent because none of the ${pendingMembers.length} selected pending member(s) have an E-mail address set.`,
        missingMembers: missingEmailMembers,
        validMembers: [],
        severity: "error",
      });
      return;
    }

    // Case 2: SOME members have no email set -> show warning popup with options
    if (missingEmailMembers.length > 0 && validEmailMembers.length > 0) {
      setInviteErrorDialog({
        open: true,
        title: "Missing E-mail Warning",
        message: `${missingEmailMembers.length} of the ${pendingMembers.length} selected member(s) do not have an E-mail address set and will be skipped.`,
        missingMembers: missingEmailMembers,
        validMembers: validEmailMembers,
        severity: "warning",
      });
      return;
    }

    // Case 3: ALL selected members have valid emails -> show confirmation dialog
    setConfirmBulkInvite({
      open: true,
      members: validEmailMembers,
    });
  };

  const isAllSelected = selectableMembers.length > 0 && selectableMembers.every((m) => selectedIds.includes(m._id));
  const isIndeterminate = selectedIds.length > 0 && !isAllSelected;

  const singleDeleteHasEntries = Boolean(
    singleDeleteState.summary?.hasEntries ||
      (Number(singleDeleteState.member?.totalEntries) || 0) > 0 ||
      (Number(singleDeleteState.member?.pendingReceiveAmount) || 0) > 0 ||
      (Number(singleDeleteState.member?.pendingPayAmount) || 0) > 0
  );

  const bulkDeleteHasEntries = Boolean(
    bulkDeleteState.summary?.hasEntries ||
      selectedIds.some((id) => {
        const m = members.find((row) => row._id === id);
        return (
          (Number(m?.totalEntries) || 0) > 0 ||
          (Number(m?.pendingReceiveAmount) || 0) > 0 ||
          (Number(m?.pendingPayAmount) || 0) > 0
        );
      })
  );

  return (
    <Box sx={{ p: { xs: 1.5, sm: 2.5, md: 3 }, maxWidth: 1200, mx: 'auto', width: '100%', boxSizing: 'border-box' }}>
      {/* Top Header & Actions */}
      <Box
        sx={{
          display: "flex",
          flexDirection: { xs: "column", sm: "row" },
          justifyContent: "space-between",
          alignItems: { xs: "flex-start", sm: "center" },
          gap: { xs: 1.5, sm: 2 },
          mb: { xs: 2, sm: 3 },
        }}
      >
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          Members
        </Typography>

        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
          {/* Filter Button */}
          <Button variant="outlined" startIcon={<FilterListIcon sx={{ fontSize: 16 }} />} onClick={() => setIsFilterOpen(true)} size="small" sx={{ borderRadius: 2, textTransform: "none", fontWeight: 600, fontSize: "0.8rem", height: 30, px: 1.25 }}>
            Filter{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ""}
          </Button>

          {/* Invite Members Button */}
          <Button variant="contained" startIcon={<PersonAddIcon sx={{ fontSize: 16 }} />} onClick={() => setIsInviteOpen(true)} size="small" sx={{ borderRadius: 2, textTransform: "none", fontWeight: 600, fontSize: "0.8rem", height: 30, px: 1.25 }}>
            Invite Members
          </Button>

          {/* Bulk Actions Menu */}
          <Menu anchorEl={bulkAnchorEl} open={Boolean(bulkAnchorEl)} onClose={() => setBulkAnchorEl(null)}>
            <MenuItem onClick={handleBulkSendInvites}>Send Invite Link</MenuItem>
            <MenuItem onClick={handleOpenBulkDelete} sx={{ color: "error.main" }}>
              Delete Selected
            </MenuItem>
          </Menu>
        </Box>
      </Box>

      {/* Members Table Card */}
      <Paper
        elevation={0}
        sx={{
          borderRadius: `${TABLE_RADIUS}px`,
          border: "1px solid #e2e8f0",
          boxShadow: "none",
          overflow: "hidden",
          width: "100%",
          maxWidth: "100%",
          bgcolor: "background.paper",
        }}
      >
        {/* Card UI for All Screens */}
        <Box>
          {/* Subheader Toolbar with Select All */}
          <Box
            sx={{
              px: { xs: 2, sm: 2.5 },
              py: 1.5,
              bgcolor: "#f8fafc",
              borderBottom: "1px solid #e2e8f0",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <Checkbox
                indeterminate={isIndeterminate}
                checked={isAllSelected}
                onChange={handleSelectAll}
                disabled={selectableMembers.length === 0}
                size="small"
                sx={{ p: 0.25 }}
              />
              <Typography variant="body2" sx={{ fontWeight: 600, color: "#475467" }}>
                Select All ({selectedIds.length > 0 ? selectedIds.length : selectableMembers.length})
              </Typography>
            </Box>
            <Button
              size="small"
              variant="outlined"
              color="secondary"
              disabled={selectedIds.length === 0}
              onClick={(e) => setBulkAnchorEl(e.currentTarget)}
              sx={{
                py: 0.25,
                px: 1.25,
                fontSize: "0.75rem",
                height: 28,
                borderRadius: 1.5,
                textTransform: "none",
                fontWeight: 600,
              }}
            >
              Bulk Actions{selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
            </Button>
          </Box>

          {loading ? (
            <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
              <CircularProgress size={32} />
            </Box>
          ) : filteredMembers.length === 0 ? (
            <Box sx={{ p: 6, textAlign: "center" }}>
              <Typography variant="body1" sx={{ fontWeight: 600, color: "text.secondary" }}>
                No members found
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                Try adjusting your filters or invite a new member
              </Typography>
            </Box>
          ) : (
            <Stack spacing={1.5} sx={{ p: { xs: 1.5, sm: 2 } }}>
              {sortedMembers.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage).map((row) => {
                const isSelected = selectedIds.includes(row._id);
                const formattedInviteDate = row.lastInviteSentAt ? formatDate(row.lastInviteSentAt) : "—";
                const hasJoined = Boolean(row.hasLoggedIn || row.joinDate);
                const formattedJoinDate = hasJoined && row.joinDate ? formatDate(row.joinDate) : "—";
                const isCurrent = isCurrentLoggedInUser(row, profile, user);
                const hasEntries =
                  (Number(row.totalEntries) || 0) > 0 ||
                  (Number(row.pendingReceiveAmount) || 0) > 0 ||
                  (Number(row.pendingPayAmount) || 0) > 0;
                const disableDelete = isCurrent;
                const deleteTooltip = isCurrent
                  ? "You cannot delete your own logged-in account"
                  : "Delete Member";
                const disableInvite = !row.email || sendingInviteId === row._id || hasJoined;
                const inviteTooltip = hasJoined ? "Member has already joined the app" : !row.email ? "No email available to send invite" : "Send App Invite Link";

                const pendingReceive = Number(row.pendingReceiveAmount) || 0;
                const pendingPay = Number(row.pendingPayAmount) || 0;
                const netDiff = pendingReceive - pendingPay;
                const totalMoney = Math.abs(netDiff);

                const isMoreReceive = pendingReceive > pendingPay;
                const isMorePay = pendingPay > pendingReceive;

                const finalTitle = isMoreReceive
                  ? "Final Receive"
                  : isMorePay
                  ? "Final Pay"
                  : "Final Receive";

                const finalColor = isMoreReceive
                  ? "#16a34a"
                  : isMorePay
                  ? "#ea580c"
                  : "#64748b";

                return (
                  <Paper
                    key={row._id}
                    elevation={0}
                    sx={{
                      p: { xs: 2, sm: 2.25 },
                      borderRadius: 3,
                      border: "1px solid #e2e8f0",
                      outline: isSelected ? "2px solid #1976d2" : "none",
                      outlineOffset: "-2px",
                      bgcolor: isSelected ? "rgba(25, 118, 210, 0.03)" : "#ffffff",
                      transition: "all 0.15s ease",
                      boxShadow: "0 1px 3px rgba(0,0,0,0.03)",
                      "&:hover": {
                        boxShadow: "0 4px 12px rgba(0,0,0,0.05)",
                      },
                    }}
                  >
                    <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 1, mb: 1 }}>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, minWidth: 0, flex: 1, overflow: "hidden" }}>
                        {!isCurrent && (
                          <Checkbox
                            checked={isSelected}
                            onChange={() => handleSelectOne(row._id)}
                            size="small"
                            sx={{ p: 0.25 }}
                          />
                        )}
                        <Box
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/members/${row._id}`);
                          }}
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            gap: 1.25,
                            minWidth: 0,
                            flex: 1,
                            overflow: "hidden",
                            cursor: "pointer",
                          }}
                        >
                          <Avatar sx={{ width: 36, height: 36, bgcolor: "#1976d2", fontSize: "0.9rem", fontWeight: 700, flexShrink: 0 }}>
                            {(row.fullName || "M")[0].toUpperCase()}
                          </Avatar>
                          <Box sx={{ minWidth: 0, flex: 1, overflow: "hidden" }}>
                            <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
                              <Typography
                                variant="subtitle1"
                                sx={{
                                  fontWeight: 700,
                                  fontSize: "0.95rem",
                                  lineHeight: 1.3,
                                  color: "primary.main",
                                  "&:hover": { textDecoration: "underline" },
                                }}
                              >
                                {capitalizeName(row.fullName)}
                              </Typography>
                              {hasJoined ? (
                                <Chip
                                  icon={<CheckCircleOutlineIcon sx={{ "&&": { fontSize: 13 } }} />}
                                  label="Joined"
                                  size="small"
                                  color="success"
                                  sx={{ height: 20, fontSize: "0.68rem", fontWeight: 700 }}
                                />
                              ) : row.inviteSent ? (
                                <Chip
                                  label="Invite Sent"
                                  size="small"
                                  color="primary"
                                  variant="outlined"
                                  sx={{ height: 20, fontSize: "0.68rem", fontWeight: 600 }}
                                />
                              ) : (
                                <Chip label="Pending" size="small" variant="outlined" sx={{ height: 20, fontSize: "0.68rem" }} />
                              )}
                            </Box>
                            <Box
                              sx={{
                                display: "flex",
                                alignItems: "center",
                                columnGap: 1.5,
                                rowGap: 0.25,
                                flexWrap: "wrap",
                                minWidth: 0,
                                mt: 0.35,
                              }}
                            >
                              {row.email || row.phoneNumber ? (
                                [
                                  row.email && { key: "email", value: row.email, Icon: EmailOutlinedIcon },
                                  row.phoneNumber && { key: "phone", value: row.phoneNumber, Icon: PhoneOutlinedIcon },
                                ]
                                  .filter(Boolean)
                                  .map(({ key, value, Icon }) => (
                                    <Box
                                      key={key}
                                      sx={{
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 0.45,
                                        color: "#64748b",
                                        minWidth: 0,
                                        maxWidth: "100%",
                                      }}
                                    >
                                      <Icon sx={{ fontSize: 13.5, flexShrink: 0 }} />
                                      <Typography
                                        variant="caption"
                                        sx={{
                                          color: "#64748b",
                                          fontSize: "0.74rem",
                                          overflow: "hidden",
                                          textOverflow: "ellipsis",
                                          whiteSpace: "nowrap",
                                        }}
                                      >
                                        {value}
                                      </Typography>
                                    </Box>
                                  ))
                              ) : (
                                <Typography variant="caption" sx={{ color: "#64748b", fontSize: "0.74rem" }}>
                                  No contact info
                                </Typography>
                              )}
                            </Box>
                          </Box>
                        </Box>
                      </Box>
                    </Box>

                    {/* Financial pending balances & Final Pay/Receive */}
                    <Box
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/members/${row._id}`);
                      }}
                      sx={{
                        display: "grid",
                        gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))" },
                        alignItems: "center",
                        gap: { xs: 0.75, sm: 1 },
                        my: 1.25,
                        p: { xs: 0.75, sm: 1 },
                        bgcolor: "#f8fafc",
                        borderRadius: 2.5,
                        border: "1px solid #f1f5f9",
                        cursor: "pointer",
                        transition: "all 0.15s ease",
                        "&:hover": { bgcolor: "#f1f5f9", borderColor: "#e2e8f0" },
                      }}
                    >
                      <Box sx={{ minWidth: 0, overflow: "hidden", px: { xs: 0.5, sm: 0.75 } }}>
                        <Typography variant="caption" sx={{ color: "#0284c7", fontSize: { xs: "0.68rem", sm: "0.7rem" }, fontWeight: 700, display: "block", textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>
                          Pending Receive
                        </Typography>
                        <Typography variant="body2" sx={{ fontWeight: 800, color: pendingReceive > 0 ? "#0369a1" : "#475569", fontSize: { xs: "0.85rem", sm: "0.875rem" }, textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap", mt: 0.25 }}>
                          ₹ {formatAmount(pendingReceive)}
                        </Typography>
                      </Box>
                      <Box sx={{ minWidth: 0, overflow: "hidden", px: { xs: 0.5, sm: 0.75 } }}>
                        <Typography variant="caption" sx={{ color: "#ea580c", fontSize: { xs: "0.68rem", sm: "0.7rem" }, fontWeight: 700, display: "block", textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>
                          Pending Pay
                        </Typography>
                        <Typography variant="body2" sx={{ fontWeight: 800, color: pendingPay > 0 ? "#c2410c" : "#475569", fontSize: { xs: "0.85rem", sm: "0.875rem" }, textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap", mt: 0.25 }}>
                          ₹ {formatAmount(pendingPay)}
                        </Typography>
                      </Box>
                      <Box
                        sx={{
                          gridColumn: { xs: "span 2", sm: "auto" },
                          minWidth: 0,
                          overflow: "hidden",
                          px: { xs: 1.25, sm: 1.25 },
                          py: { xs: 0.6, sm: 0.75 },
                          borderRadius: 2,
                          bgcolor: isMoreReceive
                            ? "rgba(16, 185, 129, 0.08)"
                            : isMorePay
                            ? "rgba(234, 88, 12, 0.08)"
                            : "rgba(100, 116, 139, 0.06)",
                          border: `1.5px solid ${
                            isMoreReceive
                              ? "#10b981"
                              : isMorePay
                              ? "#f97316"
                              : "#cbd5e1"
                          }`,
                          boxShadow: totalMoney > 0
                            ? (isMoreReceive ? "0 2px 6px rgba(16, 185, 129, 0.12)" : "0 2px 6px rgba(234, 88, 12, 0.12)")
                            : "none",
                          display: "flex",
                          flexDirection: { xs: "row", sm: "column" },
                          justifyContent: { xs: "space-between", sm: "center" },
                          alignItems: { xs: "center", sm: "flex-start" },
                        }}
                      >
                        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                          <Box
                            sx={{
                              width: 6,
                              height: 6,
                              borderRadius: "50%",
                              bgcolor: isMoreReceive ? "#10b981" : isMorePay ? "#ea580c" : "#64748b",
                              flexShrink: 0,
                            }}
                          />
                          <Typography
                            variant="caption"
                            sx={{
                              color: isMoreReceive ? "#059669" : isMorePay ? "#c2410c" : "#475569",
                              fontSize: { xs: "0.68rem", sm: "0.72rem" },
                              fontWeight: 800,
                              textTransform: "uppercase",
                              letterSpacing: "0.03em",
                              textOverflow: "ellipsis",
                              overflow: "hidden",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {finalTitle}
                          </Typography>
                        </Box>
                        <Typography
                          variant="body2"
                          sx={{
                            fontWeight: 900,
                            color: totalMoney > 0 ? (isMoreReceive ? "#047857" : "#c2410c") : "#475569",
                            fontSize: { xs: "0.85rem", sm: "0.95rem" },
                            mt: { xs: 0, sm: 0.25 },
                            textOverflow: "ellipsis",
                            overflow: "hidden",
                            whiteSpace: "nowrap",
                          }}
                        >
                          ₹ {formatAmount(totalMoney)}
                        </Typography>
                      </Box>
                    </Box>

                    {/* Date info */}
                    <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 1, my: 1, bgcolor: "#f8fafc", p: 1, borderRadius: 2 }}>
                      <Typography variant="caption" sx={{ color: "#64748b" }}>
                        <strong>Invite:</strong> {formattedInviteDate}
                      </Typography>
                      <Typography variant="caption" sx={{ color: hasJoined ? "#16a34a" : "#64748b", fontWeight: hasJoined ? 600 : 400 }}>
                        <strong>Joined:</strong> {formattedJoinDate}
                      </Typography>
                    </Box>

                    {/* Actions */}
                    <Divider sx={{ my: 1, borderColor: "#f1f5f9" }} />
                    <Box sx={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 0.75, flexWrap: "nowrap" }}>
                      <Tooltip title={inviteTooltip}>
                        <span>
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={sendingInviteId === row._id ? <CircularProgress size={12} /> : <SendIcon sx={{ fontSize: 13 }} />}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSendInvite(row._id, row.email);
                            }}
                            disabled={disableInvite}
                            sx={{
                              textTransform: "none",
                              fontSize: "0.72rem",
                              py: 0.2,
                              px: 0.9,
                              height: 26,
                              minHeight: 26,
                              borderRadius: 1.5,
                              whiteSpace: "nowrap",
                            }}
                          >
                            Invite
                          </Button>
                        </span>
                      </Tooltip>
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<EditIcon sx={{ fontSize: 13 }} />}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingMember(row);
                        }}
                        sx={{
                          textTransform: "none",
                          fontSize: "0.72rem",
                          py: 0.2,
                          px: 0.9,
                          height: 26,
                          minHeight: 26,
                          borderRadius: 1.5,
                          whiteSpace: "nowrap",
                        }}
                      >
                        Edit
                      </Button>
                      <Tooltip title={deleteTooltip}>
                        <span>
                          <Button
                            size="small"
                            variant="outlined"
                            color="error"
                            startIcon={<DeleteOutlineIcon sx={{ fontSize: 13 }} />}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenSingleDelete(row);
                            }}
                            disabled={disableDelete}
                            sx={{
                              textTransform: "none",
                              fontSize: "0.72rem",
                              py: 0.2,
                              px: 0.9,
                              height: 26,
                              minHeight: 26,
                              borderRadius: 1.5,
                              whiteSpace: "nowrap",
                            }}
                          >
                            Delete
                          </Button>
                        </span>
                      </Tooltip>
                    </Box>
                  </Paper>
                );
              })}
            </Stack>
          )}
        </Box>

        {/* Pagination Footer - Fixed to Card, Never scrolls horizontally */}
        <Divider />
        <Box sx={{ width: "100%", bgcolor: "background.paper" }}>
          <TablePagination
            rowsPerPageOptions={[5, 10, 20, 50, 100]}
            component="div"
            count={filteredMembers.length}
            rowsPerPage={rowsPerPage}
            page={page}
            onPageChange={(e, newPage) => setPage(newPage)}
            onRowsPerPageChange={(e) => {
              setRowsPerPage(parseInt(e.target.value, 10));
              setPage(0);
            }}
            sx={{
              width: "100%",
              "& .MuiTablePagination-toolbar": {
                flexWrap: { xs: "wrap", sm: "nowrap" },
                justifyContent: { xs: "center", sm: "flex-end" },
                px: { xs: 1, sm: 2 },
                gap: { xs: 0.5, sm: 0 },
              },
            }}
          />
        </Box>
      </Paper>

      {/* Mobile Floating Action Button */}
      <Fab
        color="primary"
        aria-label="Invite member"
        onClick={() => setIsInviteOpen(true)}
        sx={{
          position: "fixed",
          bottom: { xs: 76, lg: 32 },
          right: 20,
          zIndex: 1100,
          display: { xs: "flex", lg: "none" },
          bgcolor: "#1976d2",
          boxShadow: "0 6px 16px rgba(25, 118, 210, 0.4)",
        }}
      >
        <PersonAddIcon />
      </Fab>

      {/* Modals */}
      <MemberFilterModal
        open={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        title="Filter Members"
        entityLabel="Members"
        items={displayedMembers}
        currentFilters={filters}
        onApplyFilters={(newFilters) => setFilters(newFilters)}
        onResetFilters={() => setFilters(initialFilters)}
      />

      <InviteMemberModal
        open={isInviteOpen}
        existingMembers={members}
        currentUserEmail={user?.email || profile?.email || ''}
        onClose={() => setIsInviteOpen(false)}
        onMemberCreated={async (newMember, sentLink, alreadyRegistered) => {
          if (newMember) {
            setMembers((prev) => {
              if (prev.some((m) => m._id === newMember._id)) return prev;
              return [newMember, ...prev];
            });
            setPage(0);
          }
          await fetchMembers();
          let successMessage = "Member created successfully.";
          if (alreadyRegistered) {
            successMessage = `Member '${newMember?.fullName || ''}' added to your list successfully.`;
          } else if (sentLink) {
            successMessage = "Member invited successfully.";
          }
          setSnackbar({
            open: true,
            message: successMessage,
            severity: "success",
          });
        }}
      />

      <EditMemberModal
        open={Boolean(editingMember)}
        member={editingMember}
        onClose={() => setEditingMember(null)}
        onMemberUpdated={() => {
          fetchMembers();
          setSnackbar({ open: true, message: "Member updated successfully.", severity: "success" });
        }}
      />

      {/* Single Member Delete Confirmation Modal with Entries Details */}
      <Dialog
        open={singleDeleteState.open}
        onClose={() => !actionLoading && setSingleDeleteState((prev) => ({ ...prev, open: false }))}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle
          sx={{
            fontWeight: 700,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            color: "text.primary",
            pb: 1,
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <DeleteOutlineIcon color="action" sx={{ fontSize: 28 }} />
            Confirm Delete Member
          </Box>
          <IconButton
            size="small"
            onClick={() => !actionLoading && setSingleDeleteState((prev) => ({ ...prev, open: false }))}
            sx={{ color: "text.secondary" }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>

        <DialogContent dividers sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 2, pb: 2 }}>
          {singleDeleteState.loadingSummary ? (
            <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", py: 4, gap: 1.5 }}>
              <CircularProgress size={32} />
              <Typography variant="body2" color="text.secondary">
                Checking member's associated entries...
              </Typography>
            </Box>
          ) : singleDeleteHasEntries ? (
            <>
              {/* Has entries: Warning + Confirm Delete With Entries option */}
              <Alert severity="warning" sx={{ fontWeight: 500 }}>
                <strong>Warning:</strong> <strong>{capitalizeName(singleDeleteState.member?.fullName)}</strong> has <strong>{singleDeleteState.summary?.entryCount || singleDeleteState.member?.totalEntries || 1} associated entry/entries</strong>{singleDeleteState.summary?.totalAmount || singleDeleteState.member?.pendingReceiveAmount ? ` (totaling ₹ ${formatAmount(singleDeleteState.summary?.totalAmount || singleDeleteState.member?.pendingReceiveAmount || 0)})` : ''}.
              </Alert>

              {singleDeleteState.summary?.entries && singleDeleteState.summary.entries.length > 0 && (
                <Box>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
                    Associated Entries ({singleDeleteState.summary.entryCount}):
                  </Typography>
                  <Box
                    sx={{
                      maxHeight: 200,
                      overflowY: "auto",
                      border: "1px solid #e2e8f0",
                      borderRadius: 2,
                      bgcolor: "#f8fafc",
                      p: 1.5,
                      display: "flex",
                      flexDirection: "column",
                      gap: 1,
                    }}
                  >
                    {singleDeleteState.summary.entries.map((entry) => (
                      <Box
                        key={entry._id}
                        sx={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          p: 1,
                          bgcolor: "#ffffff",
                          borderRadius: 1.5,
                          border: "1px solid #e2e8f0",
                        }}
                      >
                        <Box>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {formatDate(entry.date)} • {entry.type || entry.status || "Expense"}
                          </Typography>
                          {entry.description && (
                            <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                              {entry.description}
                            </Typography>
                          )}
                        </Box>
                        <Typography variant="body2" sx={{ fontWeight: 700, color: "text.primary" }}>
                          ₹ {formatAmount(entry.amount)}
                        </Typography>
                      </Box>
                    ))}
                    {singleDeleteState.summary.entryCount > singleDeleteState.summary.entries.length && (
                      <Typography variant="caption" color="text.secondary" sx={{ textAlign: "center", pt: 0.5 }}>
                        ...and {singleDeleteState.summary.entryCount - singleDeleteState.summary.entries.length} more entry/entries
                      </Typography>
                    )}
                  </Box>
                </Box>
              )}

              <Box sx={{ p: 1.5, bgcolor: "#fef2f2", borderRadius: 2, border: "1px solid #fecaca" }}>
                <Typography variant="body2" sx={{ color: "#991b1b", fontWeight: 600, mb: 0.5 }}>
                  Note: If you delete this member, all {singleDeleteState.summary?.entryCount || singleDeleteState.member?.totalEntries || ""} associated entries will also be permanently deleted. This action cannot be undone.
                </Typography>
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      color="error"
                      checked={Boolean(singleDeleteState.confirmWithEntries)}
                      onChange={(e) => setSingleDeleteState((prev) => ({ ...prev, confirmWithEntries: e.target.checked }))}
                    />
                  }
                  label={
                    <Typography variant="body2" sx={{ fontWeight: 600, color: "text.primary" }}>
                      Confirm delete member along with all associated entries
                    </Typography>
                  }
                />
              </Box>
            </>
          ) : (
            <>
              {/* No entries: Normal confirmation details */}
              <Typography variant="body1">
                Are you sure you want to delete member <strong>{capitalizeName(singleDeleteState.member?.fullName)}</strong>?
              </Typography>
              <Box sx={{ p: 1.5, bgcolor: "#f8fafc", borderRadius: 2, border: "1px solid #e2e8f0" }}>
                <Typography variant="body2" color="text.secondary">
                  ✓ This member has <strong>no associated entries</strong>.
                </Typography>
              </Box>
              <Typography variant="caption" color="text.secondary">
                This action cannot be undone.
              </Typography>
            </>
          )}
        </DialogContent>

        <DialogActions sx={{ p: 2 }}>
          <Button
            onClick={() => setSingleDeleteState((prev) => ({ ...prev, open: false }))}
            disabled={actionLoading}
            color="inherit"
            variant="text"
          >
            Cancel
          </Button>
          <Button
            onClick={handleConfirmSingleDelete}
            color="error"
            variant="contained"
            disabled={
              actionLoading ||
              singleDeleteState.loadingSummary ||
              (singleDeleteHasEntries && !singleDeleteState.confirmWithEntries)
            }
            startIcon={actionLoading ? <CircularProgress size={18} /> : <DeleteOutlineIcon />}
          >
            {actionLoading
              ? "Deleting..."
              : singleDeleteHasEntries
              ? "Confirm Delete"
              : "Delete Member"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Bulk Delete Members Confirmation Modal with Entries Details */}
      <Dialog
        open={bulkDeleteState.open}
        onClose={() => !actionLoading && setBulkDeleteState((prev) => ({ ...prev, open: false }))}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle
          sx={{
            fontWeight: 700,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            color: "text.primary",
            pb: 1,
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <DeleteOutlineIcon color="action" sx={{ fontSize: 28 }} />
            Confirm Bulk Delete Members
          </Box>
          <IconButton
            size="small"
            onClick={() => !actionLoading && setBulkDeleteState((prev) => ({ ...prev, open: false }))}
            sx={{ color: "text.secondary" }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>

        <DialogContent dividers sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 2, pb: 2 }}>
          {bulkDeleteState.loadingSummary ? (
            <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", py: 4, gap: 1.5 }}>
              <CircularProgress size={32} />
              <Typography variant="body2" color="text.secondary">
                Checking selected members' associated entries...
              </Typography>
            </Box>
          ) : bulkDeleteHasEntries ? (
            <>
              {/* Has entries: Warning + Confirm Bulk Delete With Entries option */}
              <Alert severity="warning" sx={{ fontWeight: 500 }}>
                <strong>Warning:</strong> One or more selected members have <strong>{bulkDeleteState.summary?.entryCount || 1} associated entry/entries</strong>{bulkDeleteState.summary?.totalAmount ? ` (totaling ₹ ${formatAmount(bulkDeleteState.summary.totalAmount)})` : ''}.
              </Alert>

              {bulkDeleteState.summary?.memberSummary && bulkDeleteState.summary.memberSummary.length > 0 && (
                <Box>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
                    Breakdown by Member:
                  </Typography>
                  <Box
                    sx={{
                      maxHeight: 200,
                      overflowY: "auto",
                      border: "1px solid #e2e8f0",
                      borderRadius: 2,
                      bgcolor: "#f8fafc",
                      p: 1.5,
                      display: "flex",
                      flexDirection: "column",
                      gap: 1,
                    }}
                  >
                    {bulkDeleteState.summary.memberSummary.map((m) => (
                      <Box
                        key={m._id}
                        sx={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          p: 1,
                          bgcolor: "#ffffff",
                          borderRadius: 1.5,
                          border: "1px solid #e2e8f0",
                        }}
                      >
                        <Typography variant="body2" sx={{ fontWeight: 600, textTransform: "capitalize" }}>
                          {capitalizeName(m.fullName)}
                        </Typography>
                        <Typography variant="body2" sx={{ fontWeight: 600, color: m.count > 0 ? "error.main" : "text.secondary" }}>
                          {m.count > 0 ? `${m.count} entries (₹ ${formatAmount(m.totalAmount)})` : "No entries"}
                        </Typography>
                      </Box>
                    ))}
                  </Box>
                </Box>
              )}

              <Box sx={{ p: 1.5, bgcolor: "#fef2f2", borderRadius: 2, border: "1px solid #fecaca" }}>
                <Typography variant="body2" sx={{ color: "#991b1b", fontWeight: 600, mb: 0.5 }}>
                  Note: If you delete the selected members, all {bulkDeleteState.summary?.entryCount || ""} associated entries will also be permanently deleted. This action cannot be undone.
                </Typography>
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      color="error"
                      checked={Boolean(bulkDeleteState.confirmWithEntries)}
                      onChange={(e) => setBulkDeleteState((prev) => ({ ...prev, confirmWithEntries: e.target.checked }))}
                    />
                  }
                  label={
                    <Typography variant="body2" sx={{ fontWeight: 600, color: "text.primary" }}>
                      Confirm delete selected members along with all associated entries
                    </Typography>
                  }
                />
              </Box>
            </>
          ) : (
            <>
              {/* No entries: Normal confirmation details */}
              <Typography variant="body1">
                Are you sure you want to delete <strong>{selectedIds.length} selected members</strong>?
              </Typography>
              <Box sx={{ p: 1.5, bgcolor: "#f8fafc", borderRadius: 2, border: "1px solid #e2e8f0" }}>
                <Typography variant="body2" color="text.secondary">
                  ✓ None of the selected members have associated entries in the Entries page.
                </Typography>
              </Box>
              <Typography variant="caption" color="text.secondary">
                This action cannot be undone.
              </Typography>
            </>
          )}
        </DialogContent>

        <DialogActions sx={{ p: 2 }}>
          <Button
            onClick={() => setBulkDeleteState((prev) => ({ ...prev, open: false }))}
            disabled={actionLoading}
            color="inherit"
            variant="text"
          >
            Cancel
          </Button>
          <Button
            onClick={handleConfirmBulkDelete}
            color="error"
            variant="contained"
            disabled={
              actionLoading ||
              bulkDeleteState.loadingSummary ||
              (bulkDeleteHasEntries && !bulkDeleteState.confirmWithEntries)
            }
            startIcon={actionLoading ? <CircularProgress size={18} /> : <DeleteOutlineIcon />}
          >
            {actionLoading
              ? "Deleting..."
              : bulkDeleteHasEntries
              ? `Confirm Delete (${selectedIds.length})`
              : `Delete ${selectedIds.length} Members`}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Visible Error Popup Dialog for Bulk Invites */}
      <Dialog
        open={inviteErrorDialog.open}
        onClose={() => setInviteErrorDialog((prev) => ({ ...prev, open: false }))}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle
          sx={{
            fontWeight: 700,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            color: inviteErrorDialog.severity === "error" ? "error.main" : "warning.dark",
            pb: 1,
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            {inviteErrorDialog.severity === "error" ? (
              <ErrorOutlineIcon color="error" sx={{ fontSize: 28 }} />
            ) : (
              <WarningAmberIcon color="warning" sx={{ fontSize: 28 }} />
            )}
            {inviteErrorDialog.title}
          </Box>
          <IconButton
            size="small"
            onClick={() => setInviteErrorDialog((prev) => ({ ...prev, open: false }))}
            sx={{ color: "text.secondary" }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 2 }}>
          <Alert severity={inviteErrorDialog.severity || "error"}>
            {inviteErrorDialog.message}
          </Alert>

          {inviteErrorDialog.missingMembers.length > 0 && (
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1, color: "text.primary" }}>
                Members without E-mail ({inviteErrorDialog.missingMembers.length}):
              </Typography>
              <Box
                sx={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 1,
                  p: 1.5,
                  bgcolor: "#fef2f2",
                  borderRadius: 2,
                  border: "1px solid #fecaca",
                }}
              >
                {inviteErrorDialog.missingMembers.map((m) => (
                  <Chip
                    key={m._id}
                    label={capitalizeName(m.fullName)}
                    size="small"
                    color="error"
                    variant="outlined"
                    sx={{ bgcolor: "#ffffff", fontWeight: 500, textTransform: "capitalize" }}
                  />
                ))}
              </Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
                * Invite links require a valid email address. Click the Edit icon on each member to add their email before sending invites.
              </Typography>
            </Box>
          )}

          {inviteErrorDialog.validMembers.length > 0 && (
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1, color: "text.primary" }}>
                Members ready to receive invites ({inviteErrorDialog.validMembers.length}):
              </Typography>
              <Box
                sx={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 1,
                  p: 1.5,
                  bgcolor: "#f0fdf4",
                  borderRadius: 2,
                  border: "1px solid #bbf7d0",
                }}
              >
                {inviteErrorDialog.validMembers.map((m) => (
                  <Chip
                    key={m._id}
                    label={`${capitalizeName(m.fullName)} (${m.email})`}
                    size="small"
                    color="success"
                    variant="outlined"
                    sx={{ bgcolor: "#ffffff", fontWeight: 500 }}
                  />
                ))}
              </Box>
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button
            onClick={() => setInviteErrorDialog((prev) => ({ ...prev, open: false }))}
            disabled={actionLoading}
          >
            {inviteErrorDialog.validMembers.length > 0 ? "Cancel" : "Close"}
          </Button>
          {inviteErrorDialog.validMembers.length > 0 && (
            <Button
              variant="contained"
              color="primary"
              disabled={actionLoading}
              onClick={() => executeBulkSendInvites(inviteErrorDialog.validMembers.map((m) => m._id))}
              startIcon={actionLoading ? <CircularProgress size={18} /> : <SendIcon />}
            >
              Send to {inviteErrorDialog.validMembers.length} Member{inviteErrorDialog.validMembers.length > 1 ? "s" : ""} With E-mail
            </Button>
          )}
        </DialogActions>
      </Dialog>

      {/* Bulk Send Invites Confirmation Modal */}
      <DeleteConfirmModal
        open={confirmBulkInvite.open}
        onClose={() => setConfirmBulkInvite({ open: false, members: [] })}
        onConfirm={() => executeBulkSendInvites(confirmBulkInvite.members.map((m) => m._id))}
        title="Confirm Send Invites"
        message={`Are you sure you want to send invite links to ${confirmBulkInvite.members.length} selected member(s)?`}
        loading={actionLoading}
        confirmText="Send Invites"
        confirmColor="primary"
      />

      <AppToast
        open={snackbar.open}
        onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
        message={snackbar.message}
        severity={snackbar.severity}
      />
    </Box>
  );
};

export default MembersPage;

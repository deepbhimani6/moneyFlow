const mongoose = require("mongoose");
const { capitalizeName } = require("../utils/formatters");

const entrySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Member",
      index: true,
      default: null,
    },
    entryCreator: {
      type: String,
      trim: true,
      default: "",
    },
    receiver: {
      type: String,
      trim: true,
      default: "",
    },
    fromReceive: {
      type: String,
      trim: true,
      default: "",
    },
    fromName: {
      type: String,
      trim: true,
      default: "",
    },
    forName: {
      type: String,
      trim: true,
      default: "",
    },
    memberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Member",
      default: null,
    },
    type: {
      type: String,
      enum: ["Add Balance", "Expense", "Loan", "Received", "Split"],
      required: [true, "Type is required"],
      default: "Expense",
    },
    paymentStatus: {
      type: String,
      enum: ["Received", "Pending"],
      default: "Pending",
    },
    status: {
      type: String,
      default: function () {
        return this.type || "Expense";
      },
    },
    amount: {
      type: Number,
      required: [true, "Amount is required"],
      min: [0, "Amount cannot be negative"],
    },
    date: {
      type: String,
      required: true, // Format: YYYY-MM-DD
    },
    time: {
      type: String,
      required: true, // Format: HH:mm (or HH:mm:ss)
    },
    // Split metadata
    isSplit: {
      type: Boolean,
      default: false,
    },
    splitGroupId: {
      type: String,
      default: null,
    },
    originalTotalAmount: {
      type: Number,
      default: null,
    },
    isMine: {
      type: Boolean,
      default: false,
    },
    creatorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Member",
      index: true,
      default: null,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    isAutoSettled: {
      type: Boolean,
      default: false,
    },
    settlementGroupId: {
      type: String,
      default: null,
      index: true,
    },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } },
);

entrySchema
  .virtual("EntryCreator")
  .get(function () {
    return this.entryCreator;
  })
  .set(function (v) {
    this.entryCreator = v;
  });

entrySchema
  .virtual("forFromName")
  .get(function () {
    return this.fromName || this.fromReceive || this.entryCreator;
  })
  .set(function (v) {
    if (!this.fromName) this.fromName = v;
    if (!this.fromReceive) this.fromReceive = v;
  });

entrySchema.pre("validate", function () {
  if (!this.fromReceive && this.fromName) {
    this.fromReceive = this.fromName;
  }
  if (!this.entryCreator && this.forName) {
    this.entryCreator = this.forName;
  }
  if (!this.receiver && this.forName) {
    this.receiver = this.forName;
  }
  if (!this.receiver && this.entryCreator) {
    this.receiver = this.entryCreator;
  }
  if (!this.fromName && this.fromReceive) {
    this.fromName = this.fromReceive;
  }
  if (!this.forName && this.receiver) {
    this.forName = this.receiver;
  }
});

entrySchema.pre("save", function () {
  if (this.isModified("entryCreator") && this.entryCreator) {
    this.entryCreator = capitalizeName(this.entryCreator);
  }
  if (this.isModified("receiver") && this.receiver) {
    this.receiver = capitalizeName(this.receiver);
  }
  if (this.isModified("fromReceive") && this.fromReceive) {
    this.fromReceive = capitalizeName(this.fromReceive);
  }
  if (this.isModified("fromName") && this.fromName) {
    this.fromName = capitalizeName(this.fromName);
  }
  if (this.isModified("forName") && this.forName) {
    this.forName = capitalizeName(this.forName);
  }
});

module.exports = mongoose.model("Entry", entrySchema, "to-receive");
